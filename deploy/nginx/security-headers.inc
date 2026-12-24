# Baseline browser security headers for the SPA / API responses.
# Included from server{} and from every location that already sets add_header
# (nginx drops inherited add_header directives in those locations).
#
# HSTS is emitted only when NPM/Traefik terminated TLS (X-Forwarded-Proto=https).
# includeSubDomains is omitted until every tenant subdomain is verified HTTPS-only.
# No X-Frame-Options / CSP here — Stripe Payment Element iframes must keep working.
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Strict-Transport-Security $hsts_header_value always;
