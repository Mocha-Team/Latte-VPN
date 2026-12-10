package tunnel

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"net"
	"sync"
	"syscall"
	"time"
)

const (
	maxLineBytes       = 64 * 1024
	maxConnections     = 8
	maxAcceptBackoff   = time.Second
	initialAcceptDelay = 5 * time.Millisecond
	busyWriteTimeout   = 2 * time.Second
)

var (
	idleTimeout    = 30 * time.Second
	errLineTooLong = errors.New("request too long")
)

type request struct {
	Op     string  `json:"op"`
	Config *Config `json:"config,omitempty"`
}

type response struct {
	OK        bool   `json:"ok"`
	Error     string `json:"error,omitempty"`
	Connected bool   `json:"connected"`
}

func readLine(r *bufio.Reader) ([]byte, error) {
	var line []byte
	tooLong := false
	for {
		chunk, err := r.ReadSlice('\n')
		if !tooLong {
			line = append(line, chunk...)
			if len(line) > maxLineBytes {
				tooLong = true
				line = nil
			}
		}
		if err == bufio.ErrBufferFull {
			continue
		}
		if err != nil {
			return nil, err
		}
		if tooLong {
			return nil, errLineTooLong
		}
		return line, nil
	}
}

func isTransientAcceptError(err error) bool {
	var netErr net.Error
	if errors.As(err, &netErr) && (netErr.Timeout() || netErr.Temporary()) {
		return true
	}
	return errors.Is(err, syscall.EMFILE) || errors.Is(err, syscall.ENFILE) || errors.Is(err, syscall.ECONNABORTED)
}

type server struct {
	driver  Manager
	opMu    sync.Mutex
	mu      sync.Mutex
	closing bool
	conns   map[net.Conn]struct{}
}

func (s *server) track(conn net.Conn) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closing {
		return false
	}
	s.conns[conn] = struct{}{}
	return true
}

func (s *server) untrack(conn net.Conn) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.conns, conn)
}

func (s *server) shutdown() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closing = true
	for conn := range s.conns {
		conn.Close()
	}
}

func Serve(ln net.Listener, driver Manager) error {
	s := &server{driver: driver, conns: map[net.Conn]struct{}{}}
	slots := make(chan struct{}, maxConnections)
	var handlers sync.WaitGroup
	defer func() {
		s.shutdown()
		handlers.Wait()
	}()
	delay := initialAcceptDelay
	for {
		conn, err := ln.Accept()
		if err != nil {
			if errors.Is(err, net.ErrClosed) {
				return nil
			}
			if isTransientAcceptError(err) {
				time.Sleep(delay)
				delay = min(delay*2, maxAcceptBackoff)
				continue
			}
			return err
		}
		delay = initialAcceptDelay
		select {
		case slots <- struct{}{}:
		default:
			handlers.Add(1)
			go func() {
				defer handlers.Done()
				s.rejectBusy(conn)
			}()
			continue
		}
		if !s.track(conn) {
			<-slots
			conn.Close()
			continue
		}
		handlers.Add(1)
		go func() {
			defer handlers.Done()
			defer func() { <-slots }()
			defer s.untrack(conn)
			s.serveConn(conn)
		}()
	}
}

func (s *server) rejectBusy(conn net.Conn) {
	defer conn.Close()
	if !s.track(conn) {
		return
	}
	defer s.untrack(conn)
	conn.SetWriteDeadline(time.Now().Add(busyWriteTimeout))
	json.NewEncoder(conn).Encode(response{Error: "busy"})
}

func (s *server) serveConn(conn net.Conn) {
	defer conn.Close()
	reader := bufio.NewReaderSize(conn, 4096)
	encoder := json.NewEncoder(conn)
	for {
		conn.SetReadDeadline(time.Now().Add(idleTimeout))
		line, err := readLine(reader)
		var resp response
		switch {
		case errors.Is(err, errLineTooLong):
			resp = response{Error: err.Error()}
		case err != nil:
			return
		default:
			resp = s.handle(line)
		}
		conn.SetWriteDeadline(time.Now().Add(idleTimeout))
		if encoder.Encode(resp) != nil {
			return
		}
	}
}

func (s *server) handle(line []byte) response {
	var req request
	if err := json.Unmarshal(line, &req); err != nil {
		return response{Error: "malformed request"}
	}
	s.opMu.Lock()
	defer s.opMu.Unlock()
	s.mu.Lock()
	closing := s.closing
	s.mu.Unlock()
	if closing {
		return response{Error: "shutting down"}
	}
	switch req.Op {
	case "up":
		if req.Config == nil {
			return response{Error: "missing config"}
		}
		if err := req.Config.Validate(); err != nil {
			return response{Error: err.Error()}
		}
		if err := s.driver.Up(*req.Config); err != nil {
			return response{Error: err.Error()}
		}
		return response{OK: true, Connected: true}
	case "down":
		if err := s.driver.Down(); err != nil {
			return response{Error: err.Error()}
		}
		return response{OK: true}
	case "status":
		state, err := s.driver.Status()
		if err != nil {
			return response{Error: err.Error()}
		}
		return response{OK: true, Connected: state.Connected}
	}
	return response{Error: "unknown op"}
}

type client struct {
	dial func() (net.Conn, error)
}

func NewClient(dial func() (net.Conn, error)) Manager {
	return client{dial: dial}
}

func (c client) roundTrip(req request) (response, error) {
	conn, err := c.dial()
	if err != nil {
		return response{}, err
	}
	defer conn.Close()
	conn.SetDeadline(time.Now().Add(idleTimeout))
	if err := json.NewEncoder(conn).Encode(req); err != nil {
		return response{}, err
	}
	line, err := readLine(bufio.NewReaderSize(conn, 4096))
	if err != nil {
		if errors.Is(err, io.EOF) {
			return response{}, io.ErrUnexpectedEOF
		}
		return response{}, err
	}
	var resp response
	if err := json.Unmarshal(line, &resp); err != nil {
		return response{}, err
	}
	if !resp.OK {
		return resp, errors.New(resp.Error)
	}
	return resp, nil
}

func (c client) Up(cfg Config) error {
	_, err := c.roundTrip(request{Op: "up", Config: &cfg})
	return err
}

func (c client) Down() error {
	_, err := c.roundTrip(request{Op: "down"})
	return err
}

func (c client) Status() (State, error) {
	resp, err := c.roundTrip(request{Op: "status"})
	return State{Connected: resp.Connected}, err
}
