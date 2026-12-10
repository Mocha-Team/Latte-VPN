package vpn

import (
	"errors"

	"latte-vpn/backend/profiles"
	"latte-vpn/backend/tunnel"
)

const (
	sourceAccount = "account"
	sourceProfile = "profile"
)

func profileError(err error) error {
	switch {
	case errors.Is(err, profiles.ErrNotFound):
		return newError(CodeProfileNotFound, "That profile no longer exists.")
	case errors.Is(err, profiles.ErrName), errors.Is(err, profiles.ErrLimit):
		return newError(CodeInvalidConfig, err.Error())
	}
	return newError(CodeStorage, err.Error())
}

func (c *Controller) Profiles() ([]profiles.Profile, error) {
	list, err := c.deps.Profiles.List()
	if err != nil {
		return nil, profileError(err)
	}
	return list, nil
}

func (c *Controller) ImportProfile(name, text string) (profiles.Profile, error) {
	if _, err := tunnel.ParseConfig(text); err != nil {
		return profiles.Profile{}, newError(CodeInvalidConfig, err.Error())
	}
	profile, err := c.deps.Profiles.Add(name, text)
	if err != nil {
		return profiles.Profile{}, profileError(err)
	}
	return profile, nil
}

func (c *Controller) RenameProfile(id, name string) error {
	if err := c.deps.Profiles.Rename(id, name); err != nil {
		return profileError(err)
	}
	return nil
}

func (c *Controller) DeleteProfile(id string) error {
	c.op.Lock()
	defer c.op.Unlock()
	c.mu.Lock()
	active := c.connected && c.source == sourceProfile && c.profileID == id
	c.mu.Unlock()
	if active {
		if err := c.downLocked(); err != nil {
			return err
		}
	}
	if err := c.deps.Profiles.Delete(id); err != nil {
		return profileError(err)
	}
	if cfg, err := c.deps.Settings.Load(); err == nil && cfg.ProfileID == id {
		cfg.ProfileID = ""
		_ = c.deps.Settings.Save(cfg)
	}
	return nil
}

func (c *Controller) ConnectProfile(id string) error {
	c.markUserActed()
	c.op.Lock()
	defer c.op.Unlock()
	c.update(func() { c.connecting = true })
	err := c.connectProfileLocked(id)
	c.update(func() { c.connecting = false })
	return err
}

func (c *Controller) connectProfileLocked(id string) error {
	if err := c.checkHelper(); err != nil {
		return err
	}
	profile, err := c.deps.Profiles.Config(id)
	if err != nil {
		return profileError(err)
	}
	if err := c.bringUp(profile); err != nil {
		c.failConnect()
		return err
	}
	c.update(func() {
		c.connected = true
		c.source = sourceProfile
		c.profileID = id
	})
	if cfg, err := c.deps.Settings.Load(); err == nil {
		cfg.ProfileID = id
		_ = c.deps.Settings.Save(cfg)
	}
	return nil
}
