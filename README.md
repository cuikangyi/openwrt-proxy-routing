# OpenWrt Proxy Routing

**0.9.1** · DNS failover and IPv4 policy routing for an external proxy gateway.

Clients keep OpenWrt as their default gateway. OpenWrt redirects DNS queries by source address and routes FakeIP traffic to a separate gateway on the LAN. Ordinary traffic follows the existing routing table. No proxy core runs on the router.

| Client policy | DNS path, in priority order |
| --- | --- |
| Proxy | Proxy resolver (5302) → direct resolver (5301) → main dnsmasq (53) |
| Direct | Direct resolver (5301) → main dnsmasq (53) |
| DNS exception | Keep the original DNS destination |

The two forwarders use separate, uncached dnsmasq instances. Health checks distinguish real IPv4 replies from FakeIP replies and switch back after consecutive successes. They do not test the proxy exit itself. Manual and subscribed IPv4 destinations use the proxy gateway only for proxy clients, independently of DNS failover.

## Requirements

- OpenWrt with APK, netifd, procd, firewall4, nftables, dnsmasq-full and working IPv4 policy routing. The build targets the OpenWrt 25.12 package format.
- A LAN gateway that handles FakeIP traffic, plus proxy and direct DNS upstreams. The main dnsmasq instance must resolve independently on port 53.
- LuCI and rpcd for the web interface. English and Simplified Chinese are included. The interface follows the LuCI language setting.

## Build and install

Use apk-tools 3 with `mkpkg`. To select another executable, set `APK=/path/to/apk`.

```sh
sh build.sh
```

Copy both `0.9.1-r1.apk` files to an otherwise empty directory on the router. The packages are unsigned. Only install builds you trust. Back up your configuration and keep local administrative access available. Check free space, resolve any dnsmasq package conflict and review the simulation before installing.

```sh
apk --simulate --allow-untrusted add ./*.apk
apk --allow-untrusted add ./*.apk
fw4 check && /etc/init.d/firewall reload
/etc/init.d/rpcd reload
```

Stop if any check fails. Do not install over a manually deployed copy. In particular, migrate any custom rules out of `90-gateway-policy.nft` before removing it. Never copy an entire configuration tree over `/etc`.

## Configure

Open **Services → Proxy Routing**. Redirection is off by default. Replace the documentation addresses in [the example](examples/proxy-routing) with your own settings.

1. Select a trusted LAN and optional WireGuard interfaces. Only IPv4 sources in their assigned subnets are matched. A `/32` tunnel address does not include other peers.
2. Set the gateway, both DNS upstreams and the same FakeIP pool used by the gateway. Use two distinct, available local ports. Block WAN access to the DNS listeners.
3. Add proxy clients by IPv4 address, CIDR or range. Other clients use direct DNS. Exceptions affect DNS redirection only. ECS is optional and may expose client addresses to upstreams.
4. Check for conflicts with table `109`, priorities `10997` and `11000`, mark `0x10000`, connection mark mask `0x60000000`, route protocol `242` and loopback address `127.0.0.2`. Do not reuse another service's table.
5. Enable redirection, save and apply. Run `/etc/init.d/proxy-routing restart` and check `ubus call luci.proxy-routing status`. IPv6 and client-side encrypted DNS are outside the scope of interception.

For subscriptions, use an HTTPS list with one IPv4 address or CIDR per line. To check for due updates hourly, enable cron and add this entry to the root crontab:

```cron
17 * * * * /usr/libexec/proxy-routing-ip cron
```

### IPv6 DNS and split policies

DNS queries sent over IPv6 bypass the IPv4 source rules, even for A records. A client may alternate between the intended proxy resolver and the main router resolver. Check the DNS servers on the client and compare answers from each server.

On OpenWrt with odhcpd, if DHCPv4 already supplies the router as DNS to all affected clients, you can omit RDNSS from LAN router advertisements. Check for pending DHCP edits and record the previous value first. For the default LAN section:

```sh
uci set dhcp.lan.ra_dns='0'
uci commit dhcp
/etc/init.d/odhcpd reload
```

This leaves IPv6 routing, SLAAC and AAAA lookups available. It does not disable DHCPv6 DNS, manual resolvers or encrypted DNS. IPv6-only clients may lose DNS access. Allow old advertisements and application caches to expire, then verify DNS servers and connectivity. To revert, restore the previous value (or delete the option if originally absent), commit and reload odhcpd. The plugin never changes this setting automatically.

## Removal

Back up `/etc/config/proxy-routing` and `/etc/proxy-routing-ip/`. Remove the cron entry, stop the service and run `apk del luci-app-proxy-routing proxy-routing`. Check that `firewall.proxy_routing_sync` is gone; pending firewall edits can prevent automatic cleanup. Review the configuration before running `fw4 check && /etc/init.d/firewall reload`.

## Development

Run `unshare -n sh tests/netns.sh` on a disposable Linux test host with nftables and iproute2. The test uses real kernel routing and mocked OpenWrt services.

The compiled Chinese catalog ships in the LuCI package. After editing the translation source, rebuild it with LuCI's `po2lmo` before packaging:

```sh
po2lmo po/zh_Hans/proxy-routing.po luci-app-proxy-routing/usr/lib/lua/luci/i18n/proxy-routing.zh-cn.lmo
```
