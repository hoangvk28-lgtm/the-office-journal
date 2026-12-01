# /go/ gateway tests

`functions/go/[[path]].ts` screens and redirects every affiliate click. None
of what it does is covered by `tsc --noEmit` or by `next build`: a validator
that is too strict, or a bot pattern that is too broad, fails silently in
production as a 403 or 404 on a link a real reader clicked.

Bundle the Function, then run both suites:

```bash
npx esbuild "functions/go/[[path]].ts" --bundle --format=esm --outfile=tests/go.mjs
node tests/screen.mjs    # bot screening: real browsers through, bots blocked
node tests/all.mjs       # every real link in out/ resolves (needs a build)
```

`all.mjs` reads `queries.txt` and `asins.txt`, which are extracted from the
build output:

```bash
grep -rho 'href="/go/s?k=[^"]*"' out --include=*.html | sed 's|href="/go/s?k=||;s|"$||' | sort -u > tests/queries.txt
grep -rho 'href="/go/dp/[^"]*"' out --include=*.html | sed 's|href="/go/dp/||;s|"$||' | sort -u > tests/asins.txt
```

Both suites must pass before shipping a change to the gateway. `screen.mjs`
in particular guards the asymmetry that matters: letting one crawler through
costs a bogus click, but blocking one real browser costs a real sale.
