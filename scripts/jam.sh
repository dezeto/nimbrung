#!/bin/bash
# Starts a whole jam: YouTube Music, the tunnel, nimbrung, then the host page.
# Settings come from ~/.config/nimbrung/jam.env (see README). Ctrl-C or
# closing the window stops everything. --local (first) skips the tunnel, so
# only guests on this Wi-Fi can join. Other arguments go to nimbrung.
set -euo pipefail
cd "$(dirname "$0")/.."

LOCAL=0
if [ "${1:-}" = "--local" ]; then LOCAL=1; shift; fi

ENV_FILE="$HOME/.config/nimbrung/jam.env"
YTM_CONFIG="$HOME/Library/Application Support/YouTube Music/config.json"
NO_HISTORY="$HOME/.config/nimbrung/no-history.txt"        # block list the app loads
BLOCKER_WAS="$HOME/.config/nimbrung/ytm-blocker-was.json" # its blocker settings before the jam
HISTORY_OFF_PID="$HOME/.config/nimbrung/history-off.pid"  # the app a jam started with history off

[ -f "$ENV_FILE" ] || { echo "Missing $ENV_FILE. The README's launcher section says what goes in it."; exit 1; }
[ -x ./nimbrung ] || { echo "No ./nimbrung yet. Run make build in $PWD first."; exit 1; }
. "$ENV_FILE" # NAME, CODE, HOST_KEY, TUNNEL, PUBLIC_URL, GOOGLE_WEB_CLIENT_ID (optional)
# TUNNEL=ngrok runs ngrok on PUBLIC_URL, any other name is a cloudflared tunnel,
# and a file with no TUNNEL or PUBLIC_URL is Wi-Fi only.
if [ -z "${TUNNEL:-}" ] || [ -z "${PUBLIC_URL:-}" ]; then LOCAL=1; TUNNEL=""; fi
if [ "$LOCAL" = 0 ]; then
  TOOL=cloudflared; [ "$TUNNEL" = ngrok ] && TOOL=ngrok
  command -v "$TOOL" >/dev/null || { echo "$TOOL isn't installed. Run brew install $TOOL, then start again."; exit 1; }
fi

# Edits the app's config, which it only reads at start. "start" turns its API
# Server back on (the app sometimes switches it off; only this Mac talks to
# it, and a hostname you set yourself stays) and points its blocker at
# NO_HISTORY. "restore" puts the blocker's settings back as they were.
ytm_config() {
  [ -f "$YTM_CONFIG" ] || return 0
  python3 -I - "$YTM_CONFIG" "$1" "$NO_HISTORY" "$BLOCKER_WAS" <<'PY'
import json, os, pathlib, sys, tempfile
path, mode, no_history, blocker_was = sys.argv[1:5]
with open(path) as f:
    config = json.load(f)
before = json.dumps(config)
plugins = config.setdefault("plugins", {})
if mode == "start":
    server = plugins.setdefault("api-server", {})
    if not server.get("enabled") or "hostname" not in server:
        server["enabled"] = True
        server.setdefault("hostname", "127.0.0.1")
    # A copy left by a jam that died already holds the settings from before.
    if not os.path.exists(blocker_was):
        with open(blocker_was, "w") as f:
            json.dump(plugins.get("do-not-track"), f)
    with open(blocker_was) as f:
        blocker = json.load(f) or {}
    if not blocker.get("enabled"):
        # It was off: our list alone, so a jam doesn't start blocking ads too.
        blocker.update(enabled=True, disableDefaultLists=True, additionalBlockLists=[])
    blocker["blocker"] = "With blocklists"
    blocker["additionalBlockLists"] = blocker.get("additionalBlockLists", []) + [pathlib.Path(no_history).as_uri()]
    plugins["do-not-track"] = blocker
else:
    with open(blocker_was) as f:
        was = json.load(f)
    if was is None:
        plugins.pop("do-not-track", None)
    else:
        plugins["do-not-track"] = was
if json.dumps(config) != before:
    # A new file renamed over the old one, so a crash can't leave it cut short.
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".config.json.")
    try:
        with os.fdopen(fd, "w") as f:
            json.dump(config, f, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, os.stat(path).st_mode & 0o777)
        os.replace(tmp, path)
    except BaseException:
        os.unlink(tmp)
        raise
if mode == "restore":
    os.unlink(blocker_was)
PY
}

# Background jobs die with the script, however it ends, and the app's blocker
# settings go back: the running app keeps what it read at start.
cleanup() {
  kill $(jobs -p) 2>/dev/null || true
  # Says nothing: the menu-bar app shows the script's last line as why it stopped.
  if [ -f "$BLOCKER_WAS" ]; then ytm_config restore || true; fi
}
trap cleanup EXIT

# True when the YouTube Music that's open is one a jam started with history off.
history_is_off() {
  [ -f "$HISTORY_OFF_PID" ] && [ "$(cat "$HISTORY_OFF_PID")" = "$(pgrep -x "YouTube Music" | head -1)" ]
}

STARTED_YTM=0
if ! pgrep -xq "YouTube Music"; then
  # A jam's songs stay out of the host's YouTube history and recommendations:
  # the app's blocker drops the reports that a song played. Plays don't count
  # for the artist either while it's on.
  printf '%s\n' '||youtube.com/api/stats/playback' '||youtube.com/api/stats/delayplay' '||youtube.com/api/stats/watchtime' > "$NO_HISTORY"
  ytm_config start
  open -a "YouTube Music"
  STARTED_YTM=1
elif ! history_is_off; then
  # ponytail: never restarts the app itself, that would empty Up next mid-party.
  echo "YouTube Music was already open, so this jam's songs will show in your YouTube history. To keep them out, quit it and start the jam again."
fi

echo "Waiting for YouTube Music…"
for _ in $(seq 30); do
  curl -s -o /dev/null http://127.0.0.1:26538/ && break
  sleep 1
done
curl -s -o /dev/null http://127.0.0.1:26538/ || {
  echo "YouTube Music isn't answering. In its menu bar: Plugins → API Server [Beta] → Enabled, then start again."
  exit 1
}

if [ "$STARTED_YTM" = 1 ]; then pgrep -x "YouTube Music" | head -1 > "$HISTORY_OFF_PID"; fi

if [ "$LOCAL" = 1 ]; then
  # Wi-Fi only: no tunnel, and the server's own LAN link goes in the QR.
  (
    until curl -sf -o /dev/null http://localhost:8080/api/room; do sleep 1; done
    echo "Live on Wi-Fi. Guests: $(curl -s http://localhost:8080/api/room | python3 -c 'import json,sys; print(json.load(sys.stdin)["joinUrl"])')"
    open "http://localhost:8080/host?key=$HOST_KEY"
  ) &
  ./nimbrung -name "$NAME" -code "$CODE" -host-key "$HOST_KEY" "$@"
  exit
fi

if [ "$TUNNEL" = ngrok ]; then
  ngrok http 8080 --url "$PUBLIC_URL" --log stdout --log-level warn &
else
  cloudflared tunnel --loglevel warn run --url http://localhost:8080 "$TUNNEL" &
fi

# Opens the host page once guests could reach it. On localhost, so the host
# key never goes through the tunnel; its QR still shows the public link,
# which the server hands this computer because of -public-url.
(
  until curl -sf -o /dev/null "$PUBLIC_URL/api/room"; do sleep 1; done
  echo "Live. Guests: $PUBLIC_URL/join/$CODE"
  open "http://localhost:8080/host?key=$HOST_KEY"
) &

# The Google client ID only when there is one: guests can then link YouTube.
./nimbrung -name "$NAME" -code "$CODE" -host-key "$HOST_KEY" -public-url "$PUBLIC_URL" \
  ${GOOGLE_WEB_CLIENT_ID:+-google-web-client-id "$GOOGLE_WEB_CLIENT_ID"} "$@"
