package api

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	// youtubeWeb is plain YouTube: the one place that turns a list of video
	// IDs into a playlist without anyone signing in.
	youtubeWeb   = "https://www.youtube.com"
	youtubeMusic = "https://music.youtube.com"
	// takeHomeMax is how many songs YouTube takes in one watch_videos link.
	takeHomeMax = 50
)

// handleRecapPlaylist sends the browser to YouTube Music with the songs in
// ?ids= lined up, for the guest to save into their own account. YouTube
// Music has no link that takes video IDs, but it plays the temporary list
// plain YouTube makes from one, so that list is asked for first. If YouTube
// won't make it, the guest still lands on plain YouTube's own link. Public
// like the recap; the IDs are checked, so this fetches nothing but YouTube.
// With ?to=youtube the guest wants plain YouTube, whose own link is enough.
func (s *Server) handleRecapPlaylist(w http.ResponseWriter, r *http.Request) {
	ids := strings.Split(r.URL.Query().Get("ids"), ",")
	if len(ids) > takeHomeMax {
		writeErr(w, http.StatusBadRequest, "that's more songs than YouTube opens at once")
		return
	}
	for _, id := range ids {
		if cleanID(id) == "" {
			writeErr(w, http.StatusBadRequest, "that isn't a YouTube video ID")
			return
		}
	}
	dest := s.youtubeWeb + "/watch_videos?video_ids=" + strings.Join(ids, ",")
	if r.URL.Query().Get("to") == "youtube" {
		http.Redirect(w, r, dest, http.StatusFound)
		return
	}
	if list := tempList(r.Context(), dest); list != "" {
		dest = youtubeMusic + "/watch?v=" + ids[0] + "&list=" + url.QueryEscape(list)
	}
	http.Redirect(w, r, dest, http.StatusFound)
}

// tempList is the ID of the list YouTube redirects a watch_videos link to,
// or "" when it doesn't.
func tempList(ctx context.Context, link string) string {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, link, nil)
	if err != nil {
		return ""
	}
	// The answer is in the redirect itself; following it would load the page.
	res, err := http.DefaultTransport.RoundTrip(req)
	if err != nil {
		return ""
	}
	res.Body.Close()
	to, err := res.Location()
	if err != nil {
		return ""
	}
	return to.Query().Get("list")
}
