"""Add trusted proxy headers to the MRMS TLS server and retain Basic Auth."""
import re
import sys


def prepare(base):
    active = '\n'.join(line.split('#', 1)[0] for line in base.splitlines())
    if len(re.findall(r'\bserver\s*\{', active)) != 1 or len(re.findall(r'\blocation\s+', active)) != 1:
        raise ValueError('Expected one MRMS server and one root location.')
    listeners = re.findall(r'\blisten\s+([^;]+);', active)
    if not listeners or any(not re.match(r'(?:[^\s]+:)?8444\s+(?:.*\s)?ssl(?:\s|$)', item) for item in listeners):
        raise ValueError('Every listener must use MRMS HTTPS port 8444.')
    if re.search(r'\bsatisfy\b(?!\s+all\s*;)', active):
        raise ValueError('Only satisfy all is allowed to retain every configured access check.')
    if re.search(r'\b(?:include|rewrite|real_ip_header|error_page|proxy_cache|return)\s+', active):
        raise ValueError('Indirect or custom Nginx request policy requires review.')
    if re.search(r'\bauth_basic\s+off\s*;', active, re.I):
        raise ValueError('An auth_basic off directive is active.')
    location = list(re.finditer(r'(?ms)^(?P<indent>[ \t]*)location\s+/\s*\{(?P<body>[^{}]*)^\s*\}', base))
    upstreams = re.findall(r'\bproxy_pass\s+([^;]+);', active)
    if len(location) != 1 or upstreams != ['http://127.0.0.1:3200']:
        raise ValueError('Expected one direct loopback proxy for MRMS at port 3200.')
    match = location[0]
    body = match['body']
    if not re.search(r'(?m)^\s*proxy_pass\s+http://127\.0\.0\.1:3200\s*;', body):
        raise ValueError('The proxy must be in the root location.')
    controlled = r'Host|X-MRMS-Client-IP|X-Forwarded-(?:Host|Proto|Port|For|Server)|X-Real-IP|Forwarded|Authorization'
    body = re.sub(r'(?im)^[ \t]*proxy_set_header[ \t]+(?:' + controlled +
                      r')[ \t]+[^;\n]+;[ \t]*(?:#.*)?$', '', body)
    if re.search(r'\bproxy_set_header\s+(?:' + controlled + r')\s+', body, re.I):
        raise ValueError('Unexpected formatting of an existing MRMS proxy header.')
    proxy_headers = (
        'Host 192.168.128.139:8444', 'X-Forwarded-Host 192.168.128.139:8444',
        'X-Forwarded-Proto https', 'X-Forwarded-Port 8444', 'X-MRMS-Client-IP $realip_remote_addr',
        'X-Forwarded-For $realip_remote_addr', 'X-Real-IP $realip_remote_addr', 'Forwarded ""', 'Authorization ""',
    )
    indent = match['indent']
    headers = '\n'.join(f'{indent}    proxy_set_header {entry};' for entry in proxy_headers)
    body = body.strip('\n').rstrip()
    return base[:match.start()] + f'{indent}location / {{\n{headers}\n{body}\n{indent}}}' + base[match.end():]


if __name__ == '__main__':
    try:
        print(prepare(sys.stdin.read()), end='')
    except ValueError as error:
        raise SystemExit(f'MRMS Nginx check failed: {error}') from None
