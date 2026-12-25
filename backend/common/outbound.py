"""Guards for server-side requests to merchant-supplied URLs (webhooks, Google Sheets)."""

import ipaddress
import socket
from urllib.parse import urlsplit


class UnsafeOutboundURL(Exception):
    pass


BLOCKED_HOSTNAMES = {
    "localhost",
    "localhost.localdomain",
    "ip6-localhost",
    "ip6-loopback",
    "metadata",
    "metadata.google.internal",
}
BLOCKED_SUFFIXES = (".localhost", ".local", ".internal", ".localdomain")


def _is_public_ip(ip):
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global and not (
        ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast
        or ip.is_reserved or ip.is_unspecified
    )


def validate_outbound_url(url, *, resolve=False):
    """Reject non-http(s) URLs, credentials, and hosts that are or resolve to non-public addresses.

    When resolve=True (used right before a request), the hostname is resolved and any resolved
    address in a private, loopback, link-local, reserved or multicast range blocks the URL.
    Unresolvable hostnames are left to fail at request time instead of being trusted.
    """
    if not isinstance(url, str) or not url.strip():
        raise UnsafeOutboundURL("URL is required.")
    parsed = urlsplit(url.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise UnsafeOutboundURL("A valid http(s) URL is required.")
    if parsed.username or parsed.password:
        raise UnsafeOutboundURL("Credentials in URL are not allowed.")
    host = parsed.hostname.rstrip(".").lower()
    if host in BLOCKED_HOSTNAMES or host.endswith(BLOCKED_SUFFIXES):
        raise UnsafeOutboundURL("URL host is not allowed.")
    try:
        port = parsed.port
    except ValueError as exc:
        raise UnsafeOutboundURL("URL port is invalid.") from exc
    literal = None
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        pass
    if literal is not None:
        if not _is_public_ip(literal):
            raise UnsafeOutboundURL("URL resolves to a non-public address.")
        return url.strip()
    if resolve:
        port = port or (443 if parsed.scheme == "https" else 80)
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except (socket.gaierror, UnicodeError):
            infos = []
        for info in infos:
            address = str(info[4][0]).split("%")[0]
            try:
                ip = ipaddress.ip_address(address)
            except ValueError:
                continue
            if not _is_public_ip(ip):
                raise UnsafeOutboundURL("URL resolves to a non-public address.")
    return url.strip()
