package profiles

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unicode/utf8"

	"latte-vpn/backend/config"
	"latte-vpn/backend/tunnel"
)

const (
	maxProfiles   = 50
	maxNameLength = 64
	idBytes       = 6
	indexFile     = "profiles.json"
)

var (
	ErrNotFound = errors.New("profile not found")
	ErrLimit    = errors.New("too many profiles, delete one first")
	ErrName     = errors.New("profile name must be 1 to 64 characters")
)

type Profile struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Endpoint string `json:"endpoint"`
}

type Store struct {
	mu sync.Mutex
}

func (s *Store) List() ([]Profile, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return load()
}

func (s *Store) Add(name, text string) (Profile, error) {
	cfg, err := tunnel.ParseConfig(text)
	if err != nil {
		return Profile{}, err
	}
	host, _, _ := net.SplitHostPort(cfg.Endpoint)
	name = strings.TrimSpace(name)
	if name == "" {
		name = host
	}
	if !validName(name) {
		return Profile{}, ErrName
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := load()
	if err != nil {
		return Profile{}, err
	}
	if len(list) >= maxProfiles {
		return Profile{}, ErrLimit
	}
	var raw [idBytes]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return Profile{}, err
	}
	profile := Profile{ID: hex.EncodeToString(raw[:]), Name: name, Endpoint: cfg.Endpoint}
	if err := writeFile(profileFile(profile.ID), []byte(text)); err != nil {
		return Profile{}, err
	}
	if err := save(append(list, profile)); err != nil {
		os.Remove(profileFile(profile.ID))
		return Profile{}, err
	}
	return profile, nil
}

func (s *Store) Config(id string) (tunnel.Config, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := load()
	if err != nil {
		return tunnel.Config{}, err
	}
	if indexOf(list, id) < 0 {
		return tunnel.Config{}, ErrNotFound
	}
	raw, err := os.ReadFile(profileFile(id))
	if err != nil {
		return tunnel.Config{}, err
	}
	return tunnel.ParseConfig(string(raw))
}

func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := load()
	if err != nil {
		return err
	}
	i := indexOf(list, id)
	if i < 0 {
		return ErrNotFound
	}
	if err := save(append(list[:i], list[i+1:]...)); err != nil {
		return err
	}
	if err := os.Remove(profileFile(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

func (s *Store) Rename(id, name string) error {
	name = strings.TrimSpace(name)
	if !validName(name) {
		return ErrName
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := load()
	if err != nil {
		return err
	}
	i := indexOf(list, id)
	if i < 0 {
		return ErrNotFound
	}
	list[i].Name = name
	return save(list)
}

func validName(name string) bool {
	n := utf8.RuneCountInString(name)
	return n >= 1 && n <= maxNameLength
}

func indexOf(list []Profile, id string) int {
	for i, p := range list {
		if p.ID == id {
			return i
		}
	}
	return -1
}

func profileFile(id string) string {
	dir, err := config.Dir()
	if err != nil {
		return ""
	}
	return filepath.Join(dir, "profile-"+id+".conf")
}

func load() ([]Profile, error) {
	dir, err := config.Dir()
	if err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(filepath.Join(dir, indexFile))
	if errors.Is(err, os.ErrNotExist) {
		return []Profile{}, nil
	}
	if err != nil {
		return nil, err
	}
	var list []Profile
	if err := json.Unmarshal(raw, &list); err != nil {
		return nil, err
	}
	return list, nil
}

func save(list []Profile) error {
	dir, err := config.Dir()
	if err != nil {
		return err
	}
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	return writeFile(filepath.Join(dir, indexFile), raw)
}

func writeFile(path string, data []byte) error {
	if path == "" {
		return errors.New("config directory unavailable")
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), "profile-*.tmp")
	if err != nil {
		return err
	}
	_, writeErr := tmp.Write(data)
	chmodErr := tmp.Chmod(0o600)
	closeErr := tmp.Close()
	if err := errors.Join(writeErr, chmodErr, closeErr); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return nil
}
