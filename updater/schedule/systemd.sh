#!/usr/bin/env bash
set -euo pipefail
unit=alarmap-update
dir=${XDG_CONFIG_HOME:-"$HOME/.config"}/systemd/user
service=$dir/$unit.service
timer=$dir/$unit.timer
marker='# Managed by AlarMap updater/schedule/systemd.sh'
for file in "$service" "$timer"; do
  if [[ -L $file ]] || { [[ -e $file ]] && [[ ! -f $file || $(head -n 1 "$file") != "$marker" ]]; }; then
    echo "Unité externe conservée : $file" >&2
    exit 1
  fi
done
if [[ $# == 1 && $1 == remove ]]; then
  if [[ -f $timer ]]; then systemctl --user disable --now "$unit.timer"; fi
  rm -f -- "$timer" "$service"
  systemctl --user daemon-reload
  exit
fi
if [[ $# != 2 || $1 != install || ! -d $2 ]]; then
  echo 'Usage : systemd.sh install DOSSIER | remove' >&2
  exit 1
fi
quote_path() {
  local path=$1
  [[ $path != *[[:cntrl:]]* ]] || exit 1
  path=${path//\\/\\\\}
  path=${path//\"/\\\"}
  path=${path//%/%%}
  printf '"%s"' "$path"
}
node_path=$(type -P node)
manager=$(realpath "$(dirname "$0")/../manage.mjs")
root=$(realpath "$2")
"$node_path" "$manager" check "$root"
command_line=":$(quote_path "$node_path") $(quote_path "$manager") auto $(quote_path "$root")"
mkdir -p "$dir"
cat > "$service" <<SERVICE
$marker
[Unit]
Description=AlarMap Auto Update
[Service]
Type=oneshot
TimeoutStartSec=1h
ExecStart=$command_line
SERVICE
cat > "$timer" <<TIMER
$marker
[Unit]
Description=AlarMap Auto Update
[Timer]
OnCalendar=*-*-* 00,06,12,18:00:00
Persistent=true
[Install]
WantedBy=timers.target
TIMER
systemctl --user daemon-reload
systemctl --user enable --now "$unit.timer"
