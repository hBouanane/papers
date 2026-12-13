# Changelog

What changed in each release. Versions follow [semantic versioning](https://semver.org).

## 0.7.0

- **A calmer, lighter look**: one design system throughout, set in Inter with clean line icons. A sidebar with your
  goals and conversations shrinks to icons with its own button, and opens wide while you point at it. Pages sit on
  rounded sheets, and the reader is a sheet of its own beside the notes and the ask panel, each resizable.
- **Read several papers at once**: open papers are tabs at the top of the reader, with a back button to wherever you
  came from. The reader's tools sit in one quiet row you can keep showing or reveal only when you point at its handle.
- **Two papers side by side**: *Read beside* on another open tab puts that paper in a second pane, a whole reader of
  its own, with Swap and Close.
- **A panel with tabs you can pull out**: the panel beside the paper holds Ask, Notes, Words and Highlights; pull any
  tab out into a pane of its own, and pull it back (or press its ×) to put it back. Full view widens a pane over the
  paper.
- **Citations lead into the paper**: a section, figure or table cited in the chat (or picked on the section rail)
  glides the paper there in one movement and lands on it with a soft glow; a section gets its own outlined mark.
- **Reading time you can see**: a clock in the reader with today's minutes opens to today, your streak, this paper and
  all your reading. After two quiet minutes the page asks whether you're still there, and nothing counts meanwhile.
  Settings can turn time counting off.
- **The reader's tools fit the window**: when the row is too narrow, tools move into ⋯ by priority and come back when
  there's room; pin the row, or let it show after a short pause when you point under the tabs.
- **Notes like a document**: each paper's notes are written like a page, with blocks, tables, charts, figures, a `/`
  menu, Markdown shortcuts and tabs for pages; they're searchable with the rest of the paper. Select words and *Ask
  Papers* changes your notes (with Keep and Undo) or answers on a card you can add to them; *Ask in chat* takes the
  words to the conversation. Citations in your notes lead into the paper.
- **Choose what the AI makes for each paper**: in Settings, set each part (summary, guide, words, quiz, references) to
  *Automatic*, *When I ask* or *Hidden*. A part you turn on later is made for an older paper when you open it, not
  for all your papers at once.
- **Setup asks how to search**: on this computer, by meaning with Papers' own small model (installed for you), or by
  keywords, with nothing to install.
- **Check any answer in one click**: a citation opens the paper with the cited passage marked on its page (in the PDF
  and the Text view), found even across ligatures, hyphens and page breaks. Recall's passages and the comparison
  table's pages open the same way.
- **Answers say first how much your papers cover**: when your papers answer only part of a question, or none of it,
  the answer says so above it, and an unanswerable question gets a short "not in your papers" instead of a tour of
  unrelated passages.
- **Ask in a panel beside the page**: the conversation docks at the right while you keep browsing; its top bar lists
  your conversations (kept in this browser), starts a new one, or folds away; drag its edge to make it wider. The
  search behind each answer is one folded line. Up to 5 passages come from one paper instead of 3, which found the
  right page for 93% of the evaluation's questions instead of 81%.
- **Compare a goal's papers**: a table with one row per paper and one column per question (problem, method, data,
  main result, limitations, or your own), every cell citing its page, "Not in this paper" when it isn't. Kept per
  goal, so a new column fills only itself; export to CSV.
- **An accuracy evaluation anyone can run** (`evals/`): 61 questions on 8 open papers, each with the exact sentence
  that holds its answer; it measures whether the right paper, page and passage are found, and with `--answers`
  whether answers are correct, cite the evidence, and say when the papers can't answer.
- **Ask, from anywhere**: one ask bar goes with you through the app and knows where you are: on a paper it asks about
  that paper, on a goal about that goal's papers, elsewhere about your whole library (the context shows as a chip;
  take it off to ask everything). It rests as a short line at the bottom; near it, it says what it's for; point at it
  or press A and it opens, ready to type; it folds back when you read on. The answer opens over the page reading like
  the guide: your question as a title, the answer in the guide's type with a number after each part (click it to see
  the passage), the passages as small chips (one opens the paper at that page), a rail of your questions, and
  follow-ups that keep the conversation. The guide's own ask box rests as a line the same way.
  Behind it, Papers cuts each paper into passages with their pages (leaving out the references) and finds the right
  ones by keywords, with nothing to set up; optionally also by meaning, set up like the AI model (a provider, its key,
  a model): Papers' own small model (`uv tool install "papers-app[local-search]"`), Ollama, LM Studio, OpenAI,
  Gemini, Mistral or OpenRouter. Deep mode's library search uses the same passages.
- **Make a goal right from a paper**: in its goals, type a new goal and the paper goes in it, without leaving the page.
- **A daily reading goal, and streaks**: choose how many minutes a day (Settings, or right on the Library). The
  Library's *Today* card fills a ring as you read, counts the days in a row you reached it (and your best), and
  shows the last seven days; the reader's bar has a small ring, and reaching the goal is celebrated. Only real reading
  counts: the page in front of you, you there, not skimming or racing through. Today not reached yet doesn't break
  the streak until the day is over.
- **Search by meaning, by default and remembered**: Papers' own small model is used when it's installed (Settings can
  install it in one click); a provider only if you choose one. Vectors are kept per model, so turning it off and on,
  or going back to a model, reuses them; Settings shows what's kept per model, and frees the space of one you don't
  use. Each paper's *Getting it ready* shows whether it's in the search index yet.
- **Recall shows where**: each paper it finds comes with the passage that says it, and its page; click to open there.
- **Settings, shorter and in one shape**: you (name, language) in one place; the AI's two jobs (writing answers,
  finding passages by meaning) set up the same way; one-line hints.
- **Getting a paper ready, at a glance**: the list of parts is now a column of bubbles with icons (PDF, details,
  figures, overview, words, quiz, references), joined by a line that fills as they're done, each with one word for
  where it is. Ready ones have a tick and open with a click, the one being done turns, the next ones are dashed, and
  one that failed is red, with a one-line reason and Try again.

## 0.6.1

- **A paper can be in several goals**: it's kept once, and each goal shows it. A roadmap imported or added to a goal
  includes the papers you already have, even when they're in another goal (before, they stayed in their goal and
  the new one said "No papers yet"). In a paper's *Edit details*, tick every goal it belongs to; deleting a goal
  keeps its papers in their other goals. Libraries from before keep each paper's goal.
- **Putting papers you have into a goal is easy to find**: on a goal, *Add paper* starts with *From your library*:
  search your papers, the ones in no goal first, each saying which goals it's in already, tick several and add them.
  On a paper, its goals show under the title, each with a × to take it out, and *+ Add to a goal* is right there.
  On the Goals page, every paper in no goal shows *Add to a goal* (before, only the first 12, and only on hover).

## 0.6.0

- **Design your own roadmap**: on a goal, *Design your own* (or *Edit* on a roadmap the AI made) turns the roadmap
  into a form: name the stages and say what each gives, put papers in the order to read them (from your library or
  an arXiv, DOI or Semantic Scholar link), and add why to read each and about how long it takes.
- **Share a roadmap**: *Share* downloads the roadmap as one page anyone can open in a browser, with links to every
  paper, or copies it as text. Only the papers' public details go in it. Someone with Papers can import the page
  (Goals, *Import a roadmap someone shared*): it becomes a goal set up in one go, with that roadmap and all its
  papers in it, their PDFs downloading.
- **Figures in dark mode**: in the dark themes, figures turn dark too (white page dark, lines light, colours kept),
  in the Figures tab, the viewer, the overview and answers.

- **Send to Papers, a browser extension** (`extension/`): one click adds the paper you're looking at (arXiv, a
  journal's page, a PDF) to your library, for one of your goals if you like, or right-click a page or a link. It uses the Papers running on your
  computer, and downloads a PDF with your browser's access when the publisher needs you signed in. Load it
  unpacked in Chrome, Edge or Brave; see `extension/README.md`.
- **Questions in Papers' own look**: deleting a paper or a goal, or moving the library, now asks in a dialog that
  matches the app (and its dark themes), not the browser's grey pop-up.

- **Back to the browser**: `papers` opens Papers in a tab of your browser again and runs until Ctrl+C, as before
  0.5; the first-run setup no longer offers a desktop icon. A window of its own is still there for those who want
  it (`papers --app`, and `papers shortcut` for an icon that opens it), but it isn't the default any more: it was
  slow to open, said nothing when something went wrong, and stopped Papers after the computer slept.
- **Uploading a PDF answers at once**: the PDF and its text are saved and you can read it straight away. Its title
  and authors are looked up, its figures found and the AI's reading done afterwards, in the background (before,
  the upload waited for an online lookup and the AI, and could seem stuck). The paper's page lists each part with
  where it is (ready, being done, next, or failed with Try again), and what's ready opens with a click.
- **A paper that never finished "preparing"**: when the AI failed on a part (the overview, the words), nothing said
  so and the page waited forever. Now the page keeps watching for as long as the AI works, says when it's slower
  than usual, and shows what went wrong in plain words with a Try again button.
- **The guide is written on the server**: leaving the page, reloading it or opening another paper no longer stops
  it; come back and it's where it got to (the paper's page says it's being written). A guide that fails leaves no
  empty conversation behind, only its error with Try again; the ones left by earlier failures are cleared.
- **The right guide, and the right switch**: the guide view always shows the newest guide (or the one being
  written), and Original / Text / Guide shows Guide as soon as you open it. The chat beside the paper opens your
  latest conversation, not a guide.
- **Figures open large** when clicked in Figures & tables, like tables always did, and the large view uses the
  screen's width.
- **Figures are found ahead of time**: in the background, the paper you're looking at first, then papers just
  added, then the rest of your library, slowly; the Figures tab, the overview's figure and the guide's boxes no
  longer wait for it.
- **No more "Syntax error in text"**: a diagram the AI wrote a little wrong is mended (labels with brackets or
  colons quoted) and drawn; one that still can't be is shown as its text, never as Mermaid's error picture.

## 0.5.2

- **Papers starts even when its port is taken**: when another program uses port 8000, Papers starts on the next
  free one instead of not starting at all (which, from the desktop icon, looked like nothing happening). It also
  finds a Papers it already opened on one of those ports and opens that one, and it's your same library whatever
  the port.
- **Releases are planned**: a minor version about every two weeks, tried first as a release candidate; a patch only
  when people are stuck. Every change is now also checked the way people start Papers, on Windows, macOS and
  Linux, before it's merged (see docs/RELEASING.md).

## 0.5.1

- **The desktop icon starts Papers again on Windows**: started without a console window, Papers stopped at once
  while checking whether it could ask setup questions. If something ever goes wrong there, it's now written to
  `last-error.txt` next to Papers' settings.
- **An older Papers left running no longer gets in the way**: starting Papers while an older version still runs
  (in a forgotten terminal, say) replaces it from now on; one from before this version is left alone and the new
  one opens on the next free port, instead of a window onto the old one that didn't work.
- **Papers always stops when its window closes**, even when the browser keeps a connection open.

## 0.5.0

- **A new overview: the paper in two minutes**: instead of lists (reading plan, questions, contributions), a paper's
  overview is now what a great teacher says first: two sentences on what it does and why it matters, the problem
  with an everyday example, the one idea that makes it work drawn as steps, 3 to 5 key ideas, the headline numbers,
  the one figure to look at first, and what to keep in mind. Papers prepared before keep their key points until
  you Regenerate them.
- **The in-depth guide**: "Explain it in depth" writes the full lesson on a paper: the problem, the background you
  need, each part of the method with its formulas explained symbol by symbol and worked through with real numbers,
  the paper's figures with the parts marked, the experiments, and what the results do and don't show. It opens in a
  reader as a third view next to Original and Text, with Ask, Words and Notes beside it: switch between the paper
  and the guide like between the PDF and the text. A thin rail on the right replaces the scrollbar: it marks each
  section, shows where you are and the section's name as you move, and takes you anywhere with a click; ← → move
  between sections. Guides are kept with the paper, and any long answer in the chat can be opened there too.
- **Plain addresses**: pages have addresses like `papers.localhost:8000/papers/3/read` (no `#`, and a name of its
  own instead of "localhost"). Old bookmarks still work.
- **Papers as a desktop app, with its own icon**: `papers` now opens Papers in a window of its own instead of a
  browser tab (Edge, Chrome, Chromium, Brave or Vivaldi, on Windows, macOS and Linux; with only Firefox or Safari, a
  tab), and closing the window stops Papers; nothing is lost, everything is saved as you go. The first-run setup
  offers an icon on your desktop, and `papers shortcut` adds one any time: double-click it and Papers starts and
  opens (on Windows without a console window). `papers --browser` opens a tab that keeps running, as before.
- **The guide and the chat side by side**: the chat beside the guide reads like a second page (questions as titles,
  answers in the guide's type), with its own rail of questions and sections; hover a rail and the section names
  float out beside their marks. The newest guide always opens.
- **A guide that teaches from scratch**: the in-depth guide now starts with the paper in brief and teaches what you
  need first (the ideas the paper builds on), then the words, the key idea, each part of the method, the
  experiments and the limits, in connected paragraphs; every visual says how to read it and what to try.
- **A calmer overview**: the paper's abstract sits folded at the top, the text uses one font in a few sizes, the
  boxes respond to the pointer, and "The big picture, in one figure" picks the figure a newcomer can read, with how
  to read it. Archiving a paper no longer makes the page flash.
- **The Map's papers settle smoothly** into their corners instead of jumping up as they arrive.
- **Calmer visuals**: diagrams are drawn in the app's own font with clean shapes (no more handwriting), two things
  compared sit side by side, tables have borders, and every diagram, figure and chart fits on the screen: bar
  charts keep a modest height and never spill below their axis.

## 0.4.0

- **Explanations point at the figure**: when the passage you ask to explain refers to a figure ("shown in
  Figure 1"), the AI looks at that figure and marks the part the passage is about, right in the explanation.
- **Sharper boxes on figures**: the grid the AI points with is now like a chessboard, with names only along the
  edges and squares twice as fine, so boxes fit the part they mark much more closely. Older answers keep their boxes.
- **Comparing figures when it helps**: the AI compares figures when you ask, or when its explanation is clearer by
  showing the same thing in two figures (say, the idea you're reading about, drawn in a paper you've read); not
  otherwise.
- **Compare figures across papers, in Deep mode**: ask "compare Figure 1 with Figure 1 of <another paper>" and the AI
  looks at both side by side, then shows them next to each other with the parts that do the same job in the same
  colour. It works on figures only (not tables), asks which paper you mean when the title is unclear, and a
  comparison is shown only if the AI really looked at both figures; pairs whose boxes don't hold up are dropped.
- **Diagrams look hand-drawn**: flowcharts and the other diagrams in answers are now sketched like a whiteboard
  drawing (Excalidraw's look), with Excalidraw's handwriting for the labels. Mind maps get soft colours that
  read in both themes.
- **Works without internet**: the PDF viewer, answer formatting and formulas, diagrams, charts, widgets and the
  fonts now ship with Papers instead of loading from the internet each time. With a local model (Ollama, LM
  Studio) you can read, ask, take notes and review offline; only finding and downloading papers need a
  connection. Pages also load faster. Papers is about 8 MB bigger.
- **Uploading a paper that isn't on arXiv works again**: when its PDF had a DOI, the paper was looked up and the
  save failed on a detail that came back with it (its citation count). Now only the paper's own fields are saved.
- **Errors in plain words**: no more HTTP codes, JSON or "Request failed (500)". You're told what happened and what
  to do ("You've reached the AI's usage limit for now (it resets at 2:20am)", "The AI didn't accept the API key.
  Check it in Settings", "Papers isn't answering: check that it's still running"). The original message is under
  *Details* in the chat and in the terminal, for reporting a problem.
- **Figure quiz** (Recall): a figure from a paper you're reading or have read, and "Click the decoder". The
  right part is shown after each click, and you get a score at the end. The AI finds a figure's parts once and
  they're kept, so the next quiz on it starts at once.
- **A figure's boxes, one at a time**: when the AI boxes several parts of a figure, ‹ › walks through them, each
  highlighted with its name. Clicking a box starts a question about that part.
- **The model check-up does more and switches off what fails**: *Check this model* in Settings now also tests
  whether the model writes clean JSON (charts, formulas, widgets) and can point at the right spot on a picture.
  A model that fails gets tables and diagrams instead of charts, figures without boxes, and Quick answers instead
  of Deep for figure questions.
- **Weak models can't spoil an answer as easily**: boxes around the whole figure, the same part boxed twice, or
  more than six boxes are dropped; tool calls a model writes into its answer as text are taken out (and if
  nothing else is left, it says the model can't do Deep mode); reading times in roadmaps stay under four hours.
- **"Plot Table 2" uses the paper's numbers**: the AI is told to take a table's values from the paper, never to
  invent them.
- **Said when the paper was too long for the model**: when Settings sends only the beginning of a paper, the answer
  says so, with a link to the setting.
- **Roadmaps start with the papers a field is built on**: besides keyword searches, Papers now looks at what the
  results themselves cite, and a paper most of them reference comes first, even when no search returned it. For
  "attention" that brings *Attention Is All You Need* to the top; for causal inference, Rosenbaum and Rubin. The
  roadmap and search results mark these as *A classic* or *Cited by N of these*.
- **Searches don't come back empty when a service is busy**: Semantic Scholar is tried first, then OpenAlex, with
  arXiv only for exact titles. Calls are spaced out, results are reused for an hour, and when every service
  refuses, a card says so (with Try again) instead of showing nothing.
- **Search keys in Settings**: optional free keys for Semantic Scholar and OpenAlex make searches reliable. They're
  kept in the system keychain like the AI keys.
- **Any OpenAI-compatible server can have an API key**: choosing it now shows a key field (for DeepSeek, Together,
  xAI, a company gateway) and its server address right away, not under More options. The terminal setup asks for
  both too.
- **Diagrams have their text again**: boxes in flowcharts and other diagrams the AI drew were empty. Their labels
  were HTML, which the safety filter removed; they're now drawn as plain SVG text.
- **Questions about a figure get the figure**: asking about "Figure 1" (or pointing at it) now answers the way Deep
  mode does even when Quick is chosen, so the AI looks at the image and can put numbered boxes on its parts.
  Before, Quick mode answered from the caption only and said it couldn't point at anything.
- **A goal with no papers is one clear card**: no empty shelf, empty list and roadmap heading stacked on top of
  each other; just the card that finds papers, under the title. When a search brings nothing back, a card says
  why it may have happened and offers Try again, in place of the empty one, not under it.
- **Rename, Export BibTeX and Delete are in a More menu** on a goal's page, instead of icons always showing.
- **Fewer "nothing here" boxes**: the Library shows *Due for review* only when something is due, and the Map
  shows how to start a chain instead of a "No chains yet" box above your papers.

## 0.3.2

- **Starting is faster and never looks frozen**: a spinner shows while Papers loads and while the server starts.
  The link is printed, and the browser opened, only once the page really answers. A slow library (the Anthropic
  client) is now loaded when first used, which cuts several seconds from every start.
- **Scanned PDFs say so**: a PDF that is only pictures of pages has no text to select. The reader now tells you
  instead of leaving you to wonder why selecting does nothing.

## 0.3.1

- **Covers appear by themselves**: a paper whose PDF was still downloading kept its plain title cover until you
  opened the paper. Now every page swaps in the first page as soon as the PDF arrives, a cover that failed to
  draw is tried again, and a PDF is only visible to the app once it's completely saved.
- **Searches find the papers a topic starts from**: a keyword search for "attention mechanism" doesn't return
  *Attention Is All You Need*. The AI now also names the classics and a survey for your goal; each is looked up
  by its exact title (a title that doesn't exist is dropped) and put first, in roadmaps and in **Just search**.
- **Better results when Semantic Scholar is busy**: the arXiv search it falls back to now needs every word to
  match (it used to return papers matching any word), and a busy Semantic Scholar is skipped for a minute
  instead of being waited on before every query.
- **Goals has a road behind it**: once you have goals, your papers lie on a tilted floor along a dashed road with
  the three stages marked, on the right of the page. The papers hover and the road moves; both speed up while a
  search runs. The goal box is now as wide as Recall's.
- **Go to roadmap**: a goal with a roadmap has a button at the top that scrolls straight to it.
- **The Library always has something on the desk**: with nothing in progress it shows the next paper to start
  (*Up next*, with **Start reading** and **Overview first**) instead of an empty box, and when every paper is
  finished it says so and offers to find more or recall what you read.
- **A cleaner setup in the terminal**: a welcome box, each step as a bullet with its notes and results hanging
  under it, a pointer on the current choice, one blue accent, and a closing box with where everything went.
- **Setup asks two things, not three**: it no longer asks where to keep the app's data (it goes to the usual place,
  shown at the end, and Settings can move it). The question that stays is the folder you actually open: *Your
  papers as normal files*, with PDFs under their real titles and a notes file each. It's suggested first, an
  unusable folder is asked for again instead of being dropped silently, and it can't be the app's data folder.
- **No more crash on an unsupported Python**: on a pre-release Python the setup stopped halfway with a long
  traceback. Papers now notices before asking anything and starts itself again on Python 3.13 (through uv), or
  says what to do when uv isn't there. The README says how to install `uv`, and tests also run on Python 3.14.
- **A quiet terminal while reading PDFs**: the "fontTools is required…" lines and other notes from the PDF reader
  no longer fill the terminal. fontTools is now installed with the app, so those fonts are read properly.

## 0.3.0

- **A livelier roadmap, and searching is your choice**: a goal's roadmap is now a road of numbered stages with each
  paper's cover, and it arrives with a short animation. While papers are being searched for you see them being
  looked through, step by step. A new goal can be made with **Create without searching**, and a goal with no
  roadmap asks whether you want one instead of starting a search. Once you have goals, the Goals page shows your
  papers fanned out behind it, like Recall. The green marks are gone (the blue is used instead).
- **Goals says what it does**: the Goals page opens on *What do you want to understand?* with a **Find papers**
  button and a picture of what comes back (a reading roadmap in three stages), whether or not you have papers.
  The welcome page says the same: add a paper, or set a goal and the papers get found for you.
- **A welcome instead of empty pages**: with no papers yet, the Library opens on what the app is for, with a drawn
  paper being highlighted, asked about and scored, and three ways to start: **Add paper**, **Find papers for a
  goal**, or try it with a well-known paper in one click. Goals offers example goals to start from, the Map shows
  an example chain, and Recall says what it will search once there is something to search.
- **Reading roadmap for each goal**: the AI picks the best papers from a wide search and orders them in stages (the
  basics, the core, the newest work), with why each one and about how long it takes. Tick the ones you want, or keep
  them all; they're added to the goal and their PDFs download in the background. The roadmap stays on the goal's
  page with your progress (*Start here*, *Next up*). A new goal suggests one straight away.
- **First-run setup in the terminal**: an animated banner, then where to keep your library, an optional browsable
  folder, and which AI to use (key saved to the keychain, model picked from the provider's list, a quick check).
  `papers setup` runs it again; it's skipped outside a terminal, with `--data`, and with `--no-setup`.
- **Settings save as you change them**: no more Save buttons. One **Check it works** button for the AI, with its
  answer beside it, and the AI's state (ready, or what's missing) at the top.
- **What the AI can do**: *Look at figures* and *Interactive pages* are switches you can see (they were under More
  options), with Quick and Deep explained.
- **Where everything is kept**: Settings shows the data folder and what's in it (with sizes), where API keys are kept,
  and the optional library folder. **Move…** copies the data folder elsewhere and switches to it.
- **Visuals for any field**: the chat's interactive widgets are general now. Plots, drawings (shapes, arrows,
  curves that move), bars, grids and step-by-step walks, all with sliders, a play button and live numbers, so the AI
  can show a pendulum, a drug's half-life or supply and demand as easily as an attention pattern. They size to the
  panel, so the text stays readable.
- **Pointing at parts of a figure is accurate**: the AI sees the figure with a lettered grid and names cells, and it
  can only point at a figure it really looked at. Hover a number to light up its part.
- **Check what your model can do**: for OpenAI-compatible providers, Settings sends a tiny picture and a tiny tool
  request to the chosen model, shows whether it can see images and use tools (needed for Deep), and sets *Look at
  figures* to match.
- **More questions**: after a review or a graded quiz, ask for five more about other parts of the paper. Typed
  answers are graded in one request; blank answers aren't sent, and new questions are graded on their own.
- **Reader and chat polish**: the toolbar stays whole with the side panel open, icons replace text buttons such as
  Close, the marker's colours are reachable on hover and picking one turns the marker on, and the chat has a tidier
  composer and suggested first questions.
- Search results carry citation counts, used to rank suggestions.
- Open-source basics: code of conduct, security policy, issue and pull request templates, this changelog, and a
  README with screenshots.
- **Manage goals**: rename or delete a goal from its page. Deleting keeps its papers in your library.
- **Test yourself, two ways up front**: Flashcards or Written answers are two clear choices. Written answers show one
  question at a time, with progress, and you can grade what you've written so far.
- **"Understood" explained**: the paper's page says where the score comes from, with a link to test again.
- **Deep answers say they're still working** after a while, with the time so far.
- **Plots fit their curves**: when the range the AI chose is much taller than the curve, the axis is fitted to it.
- **The API key field can't be filled in by a password manager** (a saved password could replace your key).

## 0.2.0

- **Chat with the paper**: every Explain, Simplify, Translate or question is a conversation you can continue, with
  History per paper. Explain is a short lesson; answers have formulas, citations to sections and figures, charts,
  diagrams and interactive widgets.
- **Deep mode**: the AI searches the paper, reads sections, looks at figures and checks your library and notes
  before answering, and saves notes, highlights, words or papers when you ask (each with Undo).
- Right-to-left answers (Arabic and others) lay out right to left; each answer says which model wrote it.
- API keys move to the system keychain; long lists come a page at a time.

## 0.1.0

- First release on PyPI (`papers-app`) and as a Docker image (`ghcr.io/hbouanane/papers`).
- Goals with papers found for them, a reader with progress and hard words marked, key points, vocabulary, quizzes and
  spaced review, Recall, the Map of reference chains, a library folder for Obsidian, and a choice of AI providers.
