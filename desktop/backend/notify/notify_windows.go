package notify

import "git.sr.ht/~jackmordaunt/go-toast/v2"

func Send(title, body string) {
	n := toast.Notification{AppID: "Latte VPN", Title: title, Body: body}
	_ = n.Push()
}
