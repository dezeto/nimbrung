package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestRecapPlaylistOpensYouTubesTemporaryListInYouTubeMusic(t *testing.T) {
	makesList := true
	youtube := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if makesList && r.URL.Path == "/watch_videos" {
			http.Redirect(w, r, "/watch?v=aaaaaaaaaaa&list=TLGGtemp", http.StatusSeeOther)
		}
	}))
	defer youtube.Close()
	s := newTestServer()
	s.youtubeWeb = youtube.URL

	cases := []struct {
		name, ids  string
		makesList  bool
		wantStatus int
		wantTo     string
	}{
		{"the list opens in YouTube Music", "aaaaaaaaaaa,bbbbbbbbbbb", true, http.StatusFound,
			"https://music.youtube.com/watch?v=aaaaaaaaaaa&list=TLGGtemp"},
		{"no list falls back to plain YouTube", "aaaaaaaaaaa,bbbbbbbbbbb", false, http.StatusFound,
			youtube.URL + "/watch_videos?video_ids=aaaaaaaaaaa,bbbbbbbbbbb"},
		{"plain YouTube asked for", "aaaaaaaaaaa,bbbbbbbbbbb&to=youtube", true, http.StatusFound,
			youtube.URL + "/watch_videos?video_ids=aaaaaaaaaaa,bbbbbbbbbbb"},
		{"no songs", "", true, http.StatusBadRequest, ""},
		{"not a video ID", "aaaaaaaaaaa,../../etc", true, http.StatusBadRequest, ""},
		{"more than YouTube takes", strings.TrimSuffix(strings.Repeat("aaaaaaaaaaa,", takeHomeMax+1), ","), true, http.StatusBadRequest, ""},
	}
	for _, c := range cases {
		makesList = c.makesList
		rec := call(s, http.MethodGet, "/api/recap/playlist?ids="+c.ids, "")
		if rec.Code != c.wantStatus || rec.Header().Get("Location") != c.wantTo {
			t.Errorf("%s: %d to %q, want %d to %q", c.name, rec.Code, rec.Header().Get("Location"), c.wantStatus, c.wantTo)
		}
	}
}
