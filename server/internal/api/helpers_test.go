package api

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

func TestVideoIDFromURL(t *testing.T) {
	cases := map[string]string{
		"https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc": "dQw4w9WgXcQ",
		"https://www.youtube.com/watch?v=dQw4w9WgXcQ":          "dQw4w9WgXcQ",
		"https://youtu.be/dQw4w9WgXcQ?t=10":                    "dQw4w9WgXcQ",
		"youtube.com/shorts/dQw4w9WgXcQ":                       "dQw4w9WgXcQ",
		"https://example.com/watch?v=dQw4w9WgXcQ":              "",
		"https://music.youtube.com/playlist?list=PL123":        "",
		"not a url": "",
		"":          "",
	}
	for in, want := range cases {
		if got := VideoIDFromURL(in); got != want {
			t.Errorf("VideoIDFromURL(%q) = %q, want %q", in, got, want)
		}
	}
}

// On the host's Wi-Fi nothing sits between the laptop and the phone, so the
// server itself sends text small and says what a browser may keep.
func TestTheUIIsSentGzippedAndOnlyHashedFilesAreKept(t *testing.T) {
	script := strings.Repeat("console.log('nimbrung');\n", 200)
	static := fstest.MapFS{
		"index.html":          {Data: []byte("<!doctype html>" + strings.Repeat("<p>jam</p>", 100))},
		"assets/index-abc.js": {Data: []byte(script)},
		"logo.png":            {Data: []byte("\x89PNG not text")},
	}
	h := spaHandler(static)

	cases := []struct {
		name, path, accept  string
		wantGzip            bool
		wantCache, wantType string
	}{
		{"a hashed asset", "/assets/index-abc.js", "gzip, deflate, br", true, "public, max-age=31536000, immutable", "text/javascript; charset=utf-8"},
		{"a browser that can't unzip", "/assets/index-abc.js", "", false, "public, max-age=31536000, immutable", "text/javascript; charset=utf-8"},
		{"the page", "/", "gzip", true, "no-cache", "text/html; charset=utf-8"},
		{"a client route falls back to the page", "/join/TEST", "gzip", true, "no-cache", "text/html; charset=utf-8"},
		{"a picture is small already", "/logo.png", "gzip", false, "no-cache", "image/png"},
	}
	for _, c := range cases {
		req := httptest.NewRequest(http.MethodGet, c.path, nil)
		if c.accept != "" {
			req.Header.Set("Accept-Encoding", c.accept)
		}
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		res := rec.Result()
		if res.StatusCode != http.StatusOK {
			t.Errorf("%s: status %d", c.name, res.StatusCode)
			continue
		}
		if got := res.Header.Get("Content-Encoding") == "gzip"; got != c.wantGzip {
			t.Errorf("%s: gzip = %v, want %v", c.name, got, c.wantGzip)
		}
		if got := res.Header.Get("Cache-Control"); got != c.wantCache {
			t.Errorf("%s: Cache-Control = %q, want %q", c.name, got, c.wantCache)
		}
		if got := res.Header.Get("Content-Type"); got != c.wantType {
			t.Errorf("%s: Content-Type = %q, want %q", c.name, got, c.wantType)
		}
		if !c.wantGzip {
			continue
		}
		if rec.Body.Len() >= len(script) {
			t.Errorf("%s: %d bytes sent, no smaller than the file", c.name, rec.Body.Len())
		}
		zr, err := gzip.NewReader(rec.Body)
		if err != nil {
			t.Errorf("%s: %v", c.name, err)
			continue
		}
		body, _ := io.ReadAll(zr)
		if c.path == "/assets/index-abc.js" && string(body) != script {
			t.Errorf("%s: unzipped body isn't the file", c.name)
		}
		if c.path != "/assets/index-abc.js" && !strings.HasPrefix(string(body), "<!doctype html>") {
			t.Errorf("%s: unzipped body isn't the page", c.name)
		}
	}
}
