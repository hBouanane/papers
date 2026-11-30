# Send to Papers (browser extension)

Add the paper you're looking at to your Papers library in one click, from arXiv, a journal's page, or any PDF open
in your browser. It talks to the Papers running on your computer (start it with `papers`), so nothing else is
needed: no account, no key.

- **The button** (the Papers icon in the toolbar) shows the page you're on; *Add to my library* adds it, and
  *Open in Papers* takes you to it.
- **For a goal**: choose one of your goals in the popup (it remembers your choice, and the right-click menu uses
  it too), or none to add the paper to the library only.
- **Right-click** a page or a link: *Add this page to Papers* / *Add this link to Papers*. A notification says how it
  went; click it to open the paper.

Papers finds the paper from arXiv, DOI and Semantic Scholar links and downloads its PDF. When a publisher only lets
signed-in readers download the PDF, the extension downloads it with your browser's access and hands it to Papers.

## Install (Chrome, Edge, Brave, Vivaldi)

1. Open `chrome://extensions` (in Edge: `edge://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose this `extension` folder.
4. Pin *Send to Papers* to the toolbar.

It finds Papers by itself, including when Papers moved to another port because 8000 was busy.

## What it can reach

Only Papers on this computer (`localhost`), and the page you're on, at the moment you click the button or the menu
(Chrome's `activeTab`). It can't read your other tabs or your browsing.
