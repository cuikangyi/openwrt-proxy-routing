'use strict';
'require view';
'require form';
'require uci';
'require rpc';
'require poll';
'require dom';
'require ui';
// The service emits English messages. Translate them in the active LuCI locale.
const messages = {
    'DNS exempt': _('DNS exempt'),
    'Standard destination': _('Standard destination'),
    'IP rule · proxy clients only': _('IP rule · proxy clients only'),
    'No records': _('No records'),
    'Timeout or query failed': _('Timeout or query failed'),
    'Manual': _('Manual'),
    'Updated': _('Updated'),
    'Update failed': _('Update failed'),
    'Not updated': _('Not updated'),
    'No cache': _('No cache'),
    'entries': _('entries'),
    'Proxy': _('Proxy'),
    'Direct': _('Direct'),
    'Router proxy': _('Router proxy'),
    '(0 means off or not initialized)': _('(0 means off or not initialized)'),
    'Proxy group': _('Proxy group'),
    'Direct group': _('Direct group')
};
function localize(text) {
    return String(text || '').replace(/\(0 means off or not initialized\)|IP rule · proxy clients only|Timeout or query failed|Standard destination|Update failed|Router proxy|Direct group|Not updated|Proxy group|DNS exempt|No records|No cache|Updated|entries|Manual|Direct|Proxy/g, key => messages[key]);
}

const portOf=k=>String(uci.get('proxy-routing','main',k+'_port') || (k==='proxy'?5302:5301));

const getStatus = rpc.declare({
	object: 'luci.proxy-routing',
	method: 'status',
	expect: { '': {} }
});

function validUpstream(_section, value) {
    const parts = String(value || '').split(':');
    const port = parts.length === 1 ? '53' : parts[1];
    return (parts.length <= 2 && validFakeIpCidr(parts[0] + '/32') &&
        /^[1-9][0-9]{0,4}$/.test(port) && Number(port) <= 65535) ||
        _('Enter an IPv4 address with an optional port (1–65535), e.g. 192.0.2.2:5301.');
}

function validFakeIpCidr(value) {
	if (typeof value !== 'string')
		return false;

	const parts = value.match(/^((?:[0-9]+\.){3}[0-9]+)\/([1-9]|[12][0-9]|3[0-2])$/);
	return !!parts && parts[1].split('.').every(octet =>
		/^(0|[1-9][0-9]{0,2})$/.test(octet) && Number(octet) <= 255);
}

const statusStyles = `
.proxy-routing-overview {
	--overview-line: color-mix(in srgb, currentColor 16%, transparent);
	--overview-muted: color-mix(in srgb, currentColor 76%, transparent);
	border: 1px solid var(--overview-line);
	border-radius: 0.55rem;
	background: var(--background-color-high, Canvas);
}
.proxy-routing-overview .proxy-routing-summary {
	display: flex;
	align-items: center;
	justify-content: space-between;
	flex-wrap: wrap;
	gap: 0.55rem 1.25rem;
	padding: 0.85rem 1rem;
}
.proxy-routing-overview .proxy-routing-path {
	display: inline-flex;
	align-items: center;
	gap: 0.55rem;
	font-weight: 700;
	font-size: 1.22rem;
}
.proxy-routing-overview .proxy-routing-path::before {
	content: '';
	width: 0.55rem;
	height: 0.55rem;
	flex: 0 0 0.55rem;
	border-radius: 50%;
	background: var(--overview-indicator, #858b94);
}
.proxy-routing-overview [data-tone="primary"] { --overview-indicator: #2c9a6a; }
.proxy-routing-overview [data-tone="warning"] { --overview-indicator: #ba8019; }
.proxy-routing-overview [data-tone="error"] { --overview-indicator: #d45663; }
.proxy-routing-overview .proxy-routing-endpoint {
	padding: 0.24rem 0.55rem;
	border-radius: 0.3rem;
	background: var(--background-color-medium, transparent);
	color: inherit;
	font-size: 0.94rem;
}
.proxy-routing-overview .proxy-routing-detail {
	color: var(--overview-muted);
	font-size: 0.9rem;
}
.proxy-routing-overview .proxy-routing-details {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
	gap: 0.7rem 1.1rem;
	margin: 0;
	padding: 0.75rem 1rem 0.85rem;
	border-top: 1px solid var(--overview-line);
}
.proxy-routing-overview .proxy-routing-details dt {
	color: var(--overview-muted);
	font-size: 0.86rem;
	font-weight: 400;
}
.proxy-routing-overview .proxy-routing-details dd {
	margin: 0.2rem 0 0;
	font-weight: 600;
}
.proxy-routing-overview .pr-paths {grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr))}
.proxy-routing-details dd {white-space:pre-line;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
@media(max-width:640px){#cbi-proxy-routing > .cbi-tabmenu {display:flex; flex-wrap:wrap; gap:.25rem} #cbi-proxy-routing > .cbi-tabmenu a {padding:.48rem .55rem;white-space:nowrap}}
`;

function statusContents(status) {
	let tone = 'neutral';
	let title = _('Status unavailable');
	let detail;
	let endpoint;

	const readable = status && typeof status.map_ready === 'boolean';
	if (readable) {
		if (!status.map_ready) {
			tone = 'error';
			title = _('Firewall rules not loaded');
		}
		else if (status.target) {
			const normal = status.target === portOf('proxy') && status.direct === portOf('direct');
            tone = status.running && normal ? 'primary' : 'warning';
            title = normal ? _('Both groups healthy') : _('Using fallback');
            endpoint = _('Proxy → %s · Direct → %s').format(status.target, status.direct || '—');
		}
		else if (status.fallback_running) {
			tone = 'warning';
			title = _('Local fallback DNS');
			detail = _('Main dnsmasq is running. DNS redirection is inactive.');
		}
		else {
			tone = 'error';
			title = _('Main dnsmasq instance not detected');
		}
	}

	const summary = [E('strong', { class: 'proxy-routing-path' }, title)];
	if (endpoint)
		summary.push(E('code', { class: 'proxy-routing-endpoint' }, endpoint));
	else if (detail)
		summary.push(E('span', { class: 'proxy-routing-detail' }, detail));

	const panel = [E('div', { class: 'proxy-routing-summary', 'data-tone': tone }, summary)];
	if (readable) {
		const opt = key => uci.get('proxy-routing','main',key);
        const path = port => {
            const addr = {[portOf('proxy')]:opt('server'),[portOf('direct')]:opt('direct_server'),'53':_('Main dnsmasq')}[port];
            return addr ? port+' → '+(addr.includes(':')?addr:addr+':53') : '—';
        };
        const details = [
            [_('Router proxy'),opt('router_proxy')==='1' && opt('enabled')!=='0' ? _('On'):_('Off')],
            [_('Proxy gateway'), status.gateway || '—'],
            [_('Active DNS exceptions'), status.dns_exempt || '—'],
			[_('Health checks'), status.running ? _('Running') : _('Stopped')],
			[_('Main dnsmasq'), status.fallback_running ? _('Running') : _('Stopped')]
		];
		panel.push(E('dl', { class: 'proxy-routing-details' }, details.map(([label, value]) =>
			E('div', {}, [E('dt', {}, label), E('dd', {}, value)]))));
        const paths = [[_('Proxy group'),path(status.target)],[_('Direct group'),path(status.direct)],[_('Fallback DNS'),_('53 → Main dnsmasq')],[_('IP rules'),localize(status.iprules) || _('No active rules')]];
        panel.push(E('dl',{class:'proxy-routing-details pr-paths'},paths.map(([label,value])=>E('div',{},[E('dt',{},label),E('dd',{},[document.createTextNode(value)])]))));
    }
    return panel;
}

return view.extend({
	load() {
		return Promise.all([uci.load('proxy-routing'), L.resolveDefault(getStatus(), null), L.resolveDefault(uci.load('network').then(() => true), false)]);
	},

	render(data) {
		const map = new form.Map('proxy-routing', _('Proxy Routing'),
			_('Manage DNS forwarding, failover and FakeIP routing for LAN and WireGuard clients.'));

		map.tabbed = true;
        function page(id, title, description) {
            const sec = map.section(form.NamedSection,'main','health',title,description);
            sec.addremove=false;
            const render=sec.render.bind(sec);
            sec.render=async (...args)=>{
                const pane=await render(...args);
                pane.setAttribute('data-tab',id);
                for(const el of pane.querySelectorAll('[id="cbi-proxy-routing-main"]')) el.id+='-'+id;
                return pane;
            };
            return sec;
        }
        const overview=page('overview',_('Status'));
        const settings=page('devices',_('Client policies'));
        const dns=page('dns',_('DNS settings'),_('Fallback uses the main dnsmasq instance on port 53.'));
        const health=page('checks',_('Health checks'),_('Proxy clients fall back to direct DNS, then port 53. Direct clients fall back to port 53. Service resumes after consecutive successful checks.'));

		let field = settings.option(form.Flag, 'enabled', _('Enable DNS redirection'));
		field.default = '1';
		field.rmempty = false;

		field = settings.option(form.Flag, 'router_proxy', _('Use proxy DNS on this router'),
            _('The router follows proxy DNS failover. Only IPv4 FakeIP traffic uses the gateway. Applications with their own DNS are unaffected. Requires DNS redirection.'));
        field.default = '0';
        field.rmempty = false;
        field=settings.option(form.Value,'gateway',_('Proxy gateway IPv4 address'));
        field.datatype='ip4addr("nomask")'; field.rmempty=false;
        const lan=settings.option(form.ListValue,'lan_network',_('Trusted LAN interface'));
        lan.default='lan'; lan.rmempty=false;
        const wg=settings.option(form.MultiValue,'tunnels',_('WireGuard interfaces'));
        uci.sections('network','interface',n=>{
            const id=n['.name'];
            if(n.proto==='wireguard') wg.value(id);
            else if(!['wan','wan6','loopback'].includes(id)) lan.value(id);
        });
        for(const [key,title,def,min,max] of [
            ['route_table',_('Routing table'),109,1,252],['mark_bit',_('Routing mark bit (zero-based)'),16,1,28],
            ['proxy_port',_('Proxy DNS port'),5302,1024,65535],['direct_port',_('Direct DNS port'),5301,1024,65535]]) {
            field=(key.endsWith('_port')?dns:settings).option(form.Value,key,title);
            field.default=String(def); field.rmempty=false; field.datatype=`range(${min},${max})`;
            if(key==='direct_port') field.validate=(sid,v)=>v!==map.lookupOption('proxy_port',sid)[0].formvalue(sid)||_('Choose different ports.');
        }
        for (const [key, label, example, hint] of [
            ['server', _('Proxy DNS upstream'), '192.0.2.2:53', _('Fall back to direct DNS, then port 53')],
            ['direct_server', _('Direct DNS upstream'), '192.0.2.2:5301', _('Fall back to port 53')]
        ]) {
            field = dns.option(form.Value, key, label, hint + ' ' + _('Enter IPv4:port. The default port is 53.'));
            field.placeholder = example;
            field.validate = validUpstream;
            field.rmempty = false;
        }
        field = dns.option(form.Flag, 'ecs', _('Forward client IP (ECS /32)'), _('Strip existing ECS data. Neither forwarder caches replies.'));
        field.rmempty = false;
        field = settings.option(form.DynamicList, 'proxy_clients', _('Proxy clients'), _('Enter IPv4 addresses, CIDRs or ranges. Other devices use direct DNS. DNS exceptions take precedence.'));
        field.validate = function(section, value) {
            if (!value) return true;
            if (validFakeIpCidr(value)) return true;
            const pair = value.split('-');
            const num = v => v.split('.').reduce((a,b) => a*256+Number(b),0);
            return (pair.length <= 2 && pair.every(v => validFakeIpCidr(v+'/32')) && num(pair[0]) <= num(pair[pair.length-1])) || _('Enter an IPv4 address, CIDR or range.');
        };
        const validAddress = field.validate;
        field = settings.option(form.DynamicList, 'dns_exempt', _('Additional DNS exceptions'),
            _('These exceptions override the proxy client list. Queries to the router use port 53; other DNS destinations stay unchanged. The gateway and local DNS upstreams are exempt automatically. Enter IPv4 addresses, CIDRs or ranges. Destination routing still applies.'));
        field.rmempty = true;
        field.validate = validAddress;
        field = health.option(form.Value, 'probe_domain', _('Health check domain'),
			_('Both resolvers should return a real IPv4 address for this domain.'));
		field.datatype = 'hostname';
		field.default = 'baidu.com';
		field.rmempty = false;


		field = dns.option(form.Value, 'fake_ip_cidr', _('FakeIP IPv4 subnet'),
			_('Used for FakeIP detection, routing and blackhole protection. Match the address pool on your gateway.'));
		field.rmempty = false;
		field.validate = (_section, value) => validFakeIpCidr(value) || _('Enter a valid IPv4 network, e.g. 198.18.0.0/16.');

		field = health.option(form.Value, 'fake_ip_domain', _('FakeIP test domain'),
			_('Proxy DNS must return a FakeIP and direct DNS a real IPv4 address.'));
		field.datatype = 'hostname';
		field.rmempty = false;

		for (const [key, title, datatype, initial] of [
			['interval', _('Check interval (seconds)'), 'range(1,86400)', '30'],
			['timeout', _('Timeout (seconds)'), 'range(1,300)', '3'],
			['failure_threshold', _('Consecutive failures before failover'), 'range(1,100)', '2'],
			['recovery_threshold', _('Consecutive successes before recovery'), 'range(1,100)', '2']
		]) {
			field = health.option(form.Value, key, title);
			field.datatype = datatype;
			field.default = initial;
			field.rmempty = false;
		}

		const group = map.section(form.TypedSection, 'iprule', _('IP rules'), _('Only proxy clients use the gateway for these destinations, independently of DNS failover. Use letters, numbers and underscores for rule names. Save and apply before updating subscriptions.'));
        group.addremove = true;
        group.anonymous = false;
        let f = group.option(form.Flag,'active',_('Enabled')); f.default='1'; f.rmempty=false;
        f=group.option(form.Value,'url',_('HTTPS subscription URL'),_('Leave blank for manual entries only. Use one IPv4 address or CIDR per line. IPv6 is ignored.')); f.validate=(_,v)=>!v||/^https:\/\/[^\s]+$/.test(v)||_('Enter an HTTPS URL.');
        f=group.option(form.DynamicList,'extra',_('Additional IPv4 addresses or CIDRs'),_('Use public IPv4 addresses or aligned /8 to /32 networks.'));
        f.validate=(_,v)=>{if(!v)return true;const [ip,prefix='32']=v.split('/');return (v.split('/').length<=2 && validFakeIpCidr(ip+'/'+prefix) && +prefix>=8 && !(ip.split('.').reduce((n,k)=>n*256+Number(k),0)%Math.pow(2,32-prefix))) || _('Enter an aligned IPv4 network.');};
        f=group.option(form.ListValue,'hours',_('Automatic update interval'));f.default='24';for(const h of [0,6,12,24,72,168]) f.value(String(h),h?h+' '+_('hours'):_('Manual only'));
        const updateIPs = rpc.declare({object:'luci.proxy-routing',method:'updateips'});
        const state = E('div', { class: 'proxy-routing-overview', 'aria-live': 'polite' }, statusContents(data[1]));
		const ipState = E('div', { 'aria-live': 'polite', style: 'white-space:pre-line;margin:0 0 1em' });
        const displayIPs = status => dom.content(ipState, [document.createTextNode(localize(status?.iprules) || _('No enabled rules'))]);
        displayIPs(data[1]);
        const updateButton = E('button' ,{class:'btn cbi-button-action',type:'button',click:()=>updateIPs().then(()=>ui.addNotification(null,E('p',{},_('Update requested for all enabled subscriptions. Check the status for results.'))))},_('Update IP subscriptions now'));
        function addPanel(section, panel) {
            const render = section.render.bind(section);
            section.render = (...args) => Promise.resolve(render(...args)).then(node => {
                node.prepend(panel);
                return node;
            });
        }
        addPanel(overview, E('div', {class:'proxy-routing-state'}, [
            E('style', {}, statusStyles), E('small', {}, _('Current DNS paths · Refreshes every 5 seconds')), state
        ]));
        addPanel(group, E('div', {style:'margin-bottom:1em'}, [
            E('h3', {}, _('Subscription status')), ipState, updateButton
        ]));
        const diag = page('diagnosis',_('Diagnostics'));
        const query=rpc.declare({object:'luci.proxy-routing',method:'diagnose',params:['host','kind','client','dest'],expect:{'':{}}});
        const events=rpc.declare({object:'luci.proxy-routing',method:'history',expect:{events:''}});
        const input=(placeholder,value='')=>E('input',{class:'cbi-input-text',type:'text',placeholder,value,style:'width:100%',autocomplete:'off'});
        const host=input(_('e.g. github.com'),'github.com'), client=input(_('e.g. 192.0.2.100')), dest=input(_('e.g. 203.0.113.10'));
        const kind=E('select',{class:'cbi-input-select'},['A','AAAA','CNAME','HTTPS'].map(v=>E('option',{value:v},v)));
        const output=E('div',{'aria-live':'polite'});
        const box=()=>E('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere;max-height:22em;overflow:auto;line-height:1.65;tab-size:2'});
        const historyBox=box();
        const refresh=()=>events().then(v=>{const t=localize(v)||_('No events yet'); if(historyBox.textContent!==t)historyBox.textContent=t;}).catch(()=>historyBox.textContent=_('History unavailable'));
        const run=async()=>{
            const h=host.value.trim(),c=client.value.trim(),d=dest.value.trim();
            if((!h&&!c&&!d)||[c,d].some(x=>x&&!validFakeIpCidr(x+'/32'))||(h&&(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,252}$/.test(h)||h.includes('..')))) {output.textContent=_('Check the domain and IPv4 addresses. Enter at least one value.');return;}
            btn.disabled=true;output.textContent=_('Querying…');
            try {
                const data=await query(h,kind.value,c,d);
                output.textContent='';
                for(const [key,title] of [['device',_('Client group')],['route',_('Destination match and estimated route')],['dns'+portOf('proxy'),_('Proxy DNS ·')+' '+portOf('proxy')],['dns'+portOf('direct'),_('Direct DNS ·')+' '+portOf('direct')],['dns53',_('Fallback DNS · 53')]]){
                    if(!data[key]) continue;
                    const pre=box();pre.textContent=String(data[key]).split('\n').map((line,i)=>i ? line : localize(line)).join('\n');output.append(E('h4',{},title),pre);
                }
                if(!output.textContent)output.textContent=_('No results. Check the input.');
            } catch(e){output.textContent=_('Query failed. Check the diagnostic service or sign in again.');} finally{btn.disabled=false;}
        };
        const btn=E('button',{type:'button',class:'btn cbi-button-action',click:run},_('Run test'));
        const row=(name,el)=>E('label',{style:'display:grid;gap:.4rem;min-width:0'},[document.createTextNode(name),el]);
        addPanel(diag,E('div',{},[
            E('p',{},_('DNS policies cover IPv4 clients only. IPv6 DNS servers advertised by RA can bypass these policies. If LAN clients already receive IPv4 DNS via DHCP, consider disabling RA DNS announcements (ra_dns=0) while keeping IPv6 and SLAAC enabled.')),
            E('p',{},_('Query all three resolvers. Enter both optional IP addresses to estimate the next hop for LAN traffic.')),
            E('div',{style:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:1rem;margin:1rem 0'},[row(_('Domain name'),host),row(_('Record type'),kind),row(_('Client IPv4'),client),row(_('Destination IPv4'),dest)]),btn,output
        ]));
        addPanel(health,E('details',{style:'margin:1em 0'},[E('summary',{style:'cursor:pointer'},_('Switches and subscription updates · Last 100 entries, cleared on reboot')),historyBox]));
        refresh();poll.add(refresh,15);
        let lastState = JSON.stringify(data[1]);
        poll.add(() => L.resolveDefault(getStatus(), null).then(status => {
            const nextState = JSON.stringify(status);
            if (nextState !== lastState) {
                dom.content(state, statusContents(status));
                displayIPs(status);
                lastState = nextState;
            }
        }), 5);
        return map.render();
    }
});
