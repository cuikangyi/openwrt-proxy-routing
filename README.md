# OpenWrt Proxy Routing

**0.9.2** · DNS failover and IPv4 policy routing for an external proxy gateway.

Clients keep OpenWrt as their gateway. A single uncached dnsmasq forwarder (port 1053 by default) handles intercepted IPv4 DNS. The upstream resolver manages client policies. After consecutive probe failures the router falls back to its main dnsmasq on port 53. Probes check DNS answers, not proxy exit connectivity.

**Upgrading from the two-forwarder design:** Back up your configuration and stop the old service first. Move client policies upstream before switching. The old client list and direct DNS settings are ignored. Manual and subscribed IPv4 destinations now use the proxy gateway for all clients on selected networks except the gateway itself, including DNS-exempt clients. Review these rules before enabling.

## Requirements

- OpenWrt with APK, netifd, procd, firewall4, nftables, dnsmasq-full and working IPv4 policy routing. The build targets the OpenWrt 25.12 package format.
- A LAN gateway that handles FakeIP traffic, plus one upstream DNS server. The main dnsmasq instance must resolve independently on port 53.
- LuCI and rpcd for the web interface. English and Simplified Chinese are included. The interface follows the LuCI language setting.

## Build and install

Use apk-tools 3 with `mkpkg`. To select another executable, set `APK=/path/to/apk`.

```sh
sh build.sh
```

Copy both `0.9.2-r1.apk` files to an otherwise empty directory on the router. The packages are unsigned. Only install builds you trust. Back up your configuration and keep local administrative access available. Check free space, resolve any dnsmasq package conflict and review the simulation before installing.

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
2. Set the gateway, upstream, local port and FakeIP pool. Block WAN access to the listener.
3. Configure DNS exceptions if needed. For per-client policies enable ECS /32 and trust only the router on your upstream. Strip ECS before forwarding externally. Ensure router probes receive a FakeIP for the configured test domain.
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
