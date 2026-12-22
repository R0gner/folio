## Exploratory task

The spec names a user and a way, not cases. Planned tasks already prove the numbers; you look for what a scripted
check misses. Drive a real browser with a small Playwright script (playwright-core from the checkout, `CHROME_BIN`): real
clicks or taps, the browser's Back, a picture after every step. Change your mind midway, type wrong things, reload, go
back. Ask on every screen: is it obvious what each control does and what happened? Would I find the way back? Does the
same action look, read and behave the same on the neighbouring pages (open two of them)? Is a loading, empty or error
state finished? Is the German text natural, one word for one thing? Check the feature map's Gotchas before you record
something. Theme and language: localStorage `folio.theme` (light|dark), `folio.language` (en|de), then reload. Real quote
and search sources are off limits unless the spec allows them.
