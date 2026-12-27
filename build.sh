#!/bin/sh
set -eu
# Shared directories must remain traversable even with a private build umask.
for dir in proxy-routing/etc proxy-routing/etc/config; do
 [ "$(stat -c %a "$dir")" = 755 ] || { echo "Unexpected mode: $dir" >&2; exit 1; }
done
build(){
 name=$1; deps=$2; shift 2
 "${APK:-apk}" mkpkg "$@" -I name:"$name" -I version:0.9.0-r1 -I arch:noarch -I description:"OpenWrt proxy routing $name" -I depends:"$deps" -F "$name" -o "$name-0.9.0-r1.apk"
}
build proxy-routing 'dnsmasq-full firewall4 curl conntrack drill' --script post-install:post-install --script pre-deinstall:pre-deinstall
build luci-app-proxy-routing 'proxy-routing=0.9.0-r1 luci-base rpcd'
