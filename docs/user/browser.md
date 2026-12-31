# Built-in browser

Claude can open web pages in a browser of its own inside Dozer, and you see it and can use it too.

## What it is

Every Claude session and plain chat gets a browser of its own, with tabs. Claude drives it with tools: it can open an address, go back and forward, reload, take a screenshot, read the page, click, type, press keys, scroll, wait for text to appear, read a table, open, switch and close tabs and run JavaScript. You see the same page in the **Browser** tab of the right panel and can click and type in it too.

Website logins are kept per profile (per account for chats), separate from every other browser. Two chats on two accounts can use a browser at the same time. You need no Claude in Chrome extension and no Chrome.

A site that signs you in only until the browser closes stays signed in for 30 days, also after you restart Dozer. A site can still sign you out itself, for example after half an hour without activity; then you log in again.

The page is always 1280 pixels wide, scaled to fit the tab. When Claude clicks, an arrow glides to the spot, so you can follow it.

## How to use it

1. Ask Claude to open a page, for example `Open example.com and tell me what it says`. The first browser action of a session in view opens the panel on the **Browser** tab. A call while the tab is not shown lights a dot on its label.
2. The toolbar has **Back**, **Forward**, **Reload** and an address field. Typing `example.com` gets `https://`; `localhost` and `127.0.0.1` get `http://`.
3. The strip above the toolbar shows the tabs of this session, at most 8. **+** opens a new one, **x** closes one. A dot marks the tab Claude works in; clicking another tab only changes what you see. When Claude switches tabs, the panel follows it.
4. A link or a sign-in window that asks for a new tab gets one, in front. When your own click opened it, Claude stays in its tab; when Claude's click did, Claude works on in the new tab.
5. When a site needs a login or a code (MFA), do it yourself in the tab. Then tell Claude to go on.
6. Press **Open in window** to move the page into a window of its own (`Browser - <session title>`). **Back to panel** in that window puts it back. While it is out, the tab says `The browser of this session is open in its own window.` with a **Bring back** button.
7. Reading actions (reading a page, a screenshot, the console) never ask. Actions that change a page, such as click, type, press key, scroll, navigate and JavaScript, ask like a connector: **Allow once**, **Allow for this session** or **Deny**.
8. A download waits for your answer in a bar with **Save** and **Refuse**. **Save** puts the file in a `downloads` folder inside the session's project folder.
9. A page can ask to stay when you leave it (Business Central does while a card is open). Dozer shows a `Leave this page?` dialog with **Leave** or **Stay** (**Stay** is the default).

In the profile form, **Built-in browser** is a choice of three. **Standard** gives the sessions of that profile the browser. **Dark Mode** gives the same browser and shows pages dark; sites with a dark theme use it and Dozer darkens the others, so Claude's screenshots are dark too. **No** turns the browser off. A profile you had switched on is on Standard, one you had switched off is on No. No and the others take effect when a session starts; between Standard and Dark Mode the change reaches a page that is already open at once, without reloading it. Plain chats always use Standard.

## Limits

- Only `http` and `https` addresses open, and previews a web page makes itself, such as a PDF. Permissions of a site (camera, location and so on) are denied.
- A preview can be gone when you press **Reload**; open it again from the web app.
- At most 8 tabs per session. Closing a tab never asks, also when the page has unsaved work.
- Tabs are not kept over a restart of Dozer; your logins are.
- Passkeys do not work. When a Microsoft sign-in waits for one, a bar says `This sign-in asks for a passkey. Dozer cannot use passkeys for this site. Choose "Sign in another way".`
- A download is limited to 500 MB and is refused in a chat.
- One action at a time per profile: if another session on the same profile is using the browser, an action gives up after 20 seconds with `The browser is busy with another session on this profile. Try again.`
- Under 320 pixels of width the tab says the panel is too narrow.
- When the window shows another Mac, the Browser tab says the browser of the session runs on that Mac.
- The browser exists while the session does: it closes when you mark the session Done or quit Dozer.

## Tips

### Let Claude read a table from a web app

```
Open https://example.com/reports in the browser. Wait for the table to load, read the first table on the page, and give me the three largest rows as a list.
```

If the page asks you to sign in, log in yourself in the **Browser** tab, then say `Go on`.

### Try a local page while you build it

```
Open http://localhost:3000 in the browser, click the Sign up button, fill in a test name and email, submit the form, and tell me what error messages appear.
```

Claude can read the page's console too, so also ask it to report any red errors from the console.
