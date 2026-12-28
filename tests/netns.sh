#!/bin/sh
# Run with unshare -n sh tests/netns.sh from the repository root.
set -eu
[ "$(readlink /proc/self/ns/net)" != "$(readlink /proc/1/ns/net)" ] || exit 1
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
export PATH="$w:$PATH" W=$w
for f in proxy-routing/usr/libexec/proxy-routing-*; do
 sed -e "s|/tmp/|$w/|g;s|/usr/libexec/|$w/|g;s|/lib/functions/network.sh|$w/network|g;s|/var/lock|$w|g;s|/var/run|$w|g" "$f" > "$w/${f##*/}"
done
# Replace only platform services, retain the kernel routing and nft paths.
cat > "$w/uci" <<'EOF'
#!/bin/sh
case "${3:-$2}" in
 *.enabled|*.router_proxy) echo 1;;
 *.fake_ip_cidr) echo 198.18.0.0/16;;
 *.gateway) echo 192.0.2.2;;
 *.proto) echo wireguard;;
 *.tunnels) echo "$TUN";;
 *.proxy_port) echo "$P";;
 *.route_table) echo "$TABLE";; *.mark_bit) echo "$B";;
 *) exit 1;;
esac
EOF
cat > "$w/network" <<'EOF'
network_get_device() { if [ "$2" = lan ]; then eval "$1=$BR"; else eval "$1=tunnel0"; fi; }
network_get_subnets() { if [ "$2" = lan ]; then eval "$1=192.0.2.1/25"; else eval "$1=198.51.100.1/24"; fi; }
EOF
for x in logger ubus jsonfilter proxy-routing-log proxy-routing-ip conntrack; do echo '#!/bin/sh' > "$w/$x"; done
chmod +x "$w"/*
[ -z "$(nft list tables)" ] || exit 1
ip link set lo up
export BR TUN P TABLE B
for BR in bridge7 eth0.20; do
 TUN=; P=1053; TABLE=109; B=16; mark=0x10000
 if [ "$BR" = eth0.20 ]; then TUN=vpn; P=6402; TABLE=122; B=18; mark=0x40000; fi
 ip link add "$BR" type dummy; ip link set "$BR" up; ip address add 192.0.2.1/25 dev "$BR"
 ip rule add pref 11000 lookup 123
 if proxy-routing-fakeip apply; then exit 1; fi
 ip rule show pref 11000 | grep -q 'lookup 123'
 ip rule del pref 11000 lookup 123
 echo "nameserver 127.0.0.1" > "$w/resolv.conf"
 for action in apply reload; do
  if [ "$action" = reload ]; then nft delete table inet fw4; fi
  { echo 'table inet fw4 {'; cat proxy-routing/etc/nftables.d/*.nft; echo '}'; } | nft -f -
  if [ "$action" = apply ]; then proxy-routing-fakeip apply; else proxy-routing-fakeip; fi
  nft list chain inet fw4 gateway_destination_nat | grep -F "$BR"
  if [ -n "$TUN" ]; then nft list chain inet fw4 gateway_destination_nat | grep -F '198.51.100.0/24'; fi
  ip route get 203.0.113.1 mark "$mark" | grep "table $TABLE"
  ip route get 198.18.0.7 | grep "table $TABLE"
  nft list chain inet fw4 gateway_policy | grep -q @pr_ip_proxy
  if nft list set inet fw4 pr_clients 2>/dev/null; then exit 1; fi
  for target in "$P" 53 "$P"; do
   proxy-routing-state publish "$target"
   for map in pr_proxy pr_local_dns; do
    nft -n list map inet fw4 "$map" | grep -q "53 : $target "
   done
  done
 done
 if [ -n "$TUN" ]; then
  nft delete table inet fw4
 fi
 grep -q 127.0.0.2 "$w/resolv.conf"
 proxy-routing-fakeip stop
 grep -q 127.0.0.1 "$w/resolv.conf"
 [ -z "$(ip rule show pref 11000)$(ip rule show pref 10997)$(ip route show table "$TABLE")" ]
 [ -n "$TUN" ] || nft delete table inet fw4
 ip link del "$BR"
done
if P=53 sh "$w/proxy-routing-config"; then exit 1; fi
echo PASS
