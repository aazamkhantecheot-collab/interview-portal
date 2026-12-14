# Interview Portal

Candidate test portal plus an HR dashboard.

1. HR invites a candidate from the dashboard. The portal emails the invite from your Gmail.
   The candidate opens the portal, enters their email, and logs in with a 6-digit code sent to that email (no passwords). For quick testing this can be switched to a direct link (see "Candidate login").
2. **One test per role.** When inviting, HR picks the test (Content Analyst, Team Lead, Full Stack Developer, or General). Each test has its own questions.
3. **Parts and one clock:** the test has parts (for example Aptitude, Excel, Finance, Data quality, plus the video part). There is one clock for the whole test: the sum of every question's time (seconds per question × questions, plus the video reading and answer time, plus one minute). The candidate moves freely: **skip** a question, go back with **Previous** or the numbered question map, change an answer, or **skip a whole part** (asked to confirm) and come back to it later from the **Overview**. The server keeps the clock, so an answer after the time is up is refused.
4. **Video part:** one part of spoken answers sits between the MCQ parts (its place is set per test). The candidate can do it later, but once started it is done **in one go**: recording runs until they finish it. For each video question they get reading time, then answer out loud; they can skip a video question and answer it before finishing the part. A video question left unanswered is shown to HR as "Not answered" and is not graded.
5. **Camera:** on for the whole test (the test stops if it is turned off), but only the **video section is recorded**.
6. **Check before you send:** the Overview shows each part with how many questions are answered and the numbers of the ones left, each one click away. **Send** asks for confirmation if anything is unanswered (unanswered MCQs count as wrong), waits until the video recording has reached the server, then submits. When the clock runs out, the test is sent by itself.
7. **Chances:** leaving, refreshing or closing the page ends that chance (it counts as used). Coming back starts the next chance with a **new, harder question set** (Level 1 → Level 2 → Level 3, never repeated). After all chances are used without sending, the candidate is marked **Did not finish**.
8. The video recording is uploaded to **your Google Drive** and the local copy is deleted. The app turns the speech into text once, cuts out each answer, and the AI grades it A–D on Relevance, Content, Clarity, Confidence and Structure with a reason for each grade.
9. The dashboard shows every chance (sent or left early, level, score per section, video answers), and plays each video answer from the second it starts. HR makes the final decision.

## Run it

Needs Node.js 22.5 or newer.

```bash
npm install
cp .env.example .env.local   # then set ADMIN_PASSWORD at least
npm run dev
```

HR dashboard: http://localhost:3000/admin (log in with `ADMIN_PASSWORD`).
Candidate portal: http://localhost:3000/ (email + login code).

The app works without Drive and AI keys: tests, recording and the dashboard all run, and videos wait with "Setup needed" until you add the keys. Then press **Run again** on each video.

## Set up Google Drive and Gmail (your personal account)

1. Go to https://console.cloud.google.com, create a project (e.g. "Interview Portal").
2. **APIs & Services → Library**: enable **Google Drive API** and **Gmail API**.
3. **APIs & Services → OAuth consent screen**: choose *External*, fill the app name and your email, and add yourself under *Test users*. Then click **Publish app** (to "In production"). Without this, Google stops the connection after 7 days. The app asks for `drive.file` (only files it creates) and `gmail.send` (send only, it cannot read your mail). Because only you sign in, no Google review is needed; Google may show "Google hasn't verified this app": click *Advanced → Go to … (unsafe)* to continue.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Desktop app**. Copy the client ID and secret into `.env.local` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
5. Run `npm run drive:auth`, open the link it prints, and sign in with the Google account to use. Tick **both** permissions (Drive and Gmail). It creates an **Interview Portal** folder in that Drive (once) and saves the rest to `.env.local`.
6. Restart `npm run dev`.

Videos are stored as `Interview Portal / <Role> / <Name> (#id) / Q1.webm`, with `Q1 report.txt` beside each. The app can only see files it created itself (`drive.file`), not the rest of your Drive.

To move to the company Google account later, run step 4–5 again with that account (remove `GOOGLE_REFRESH_TOKEN` and `DRIVE_ROOT_FOLDER_ID` from `.env.local` first).

## Invite many candidates from Excel or CSV

On the dashboard: **+ Invite candidates → Upload Excel / CSV**. The file needs a heading row with name, email and role columns
(headings such as "Full Name", "Naam", "Email ID", "Post" or "Designation" are recognised; a title row above the headings is fine).
The portal shows the list as a table: rows with a problem (wrong email, missing name, same email twice, already in an interview) are
marked and not ticked, and any cell can be corrected there. **Send invites** creates the ticked candidates and emails each one.
Up to 200 rows per file. Old `.xls` files must be saved as `.xlsx` or CSV first. Nothing is saved until you press Send.

## Usage of services

Dashboard sidebar → **Reports → Usage of services** shows, for each outside service:
- **Google Drive:** size of what the portal stored, and the whole account's storage used and left.
- **Gmail:** emails sent in the last 24 hours against the daily limit (`GMAIL_DAILY_LIMIT`, default 500), by type, and failures.
- **Speech-to-text:** minutes of video transcribed (last 24 hours, this month, all) and Deepgram credit if the key may read it.
- **AI grading:** gradings, input/output tokens and cost; with OpenRouter also the account's spend and free-model requests left today.

Emails, tokens and speech minutes are counted by the portal from the day this was added; Drive and OpenRouter account numbers come from Google and OpenRouter directly.

## Candidate login

`CANDIDATE_LOGIN` in `.env.local` picks how candidates log in:

- `link` (for testing): the invite email has the candidate's personal link, and opening it starts the test with no code. On the portal home page the login code is always `TEST_OTP` (`12345`), and no login email is sent. The dashboard shows each candidate's link under Activity (Copy link / Open). Anyone with a link can open that candidate's test, so keep links private.
- `otp` (in use now): the invite links to the portal; the candidate enters their email and gets a 6-digit code by email. The rules below apply.

Change the line and restart `npm run dev` to switch.

- Invite emails and login codes are sent from the connected Gmail account (free; Gmail allows about 500 emails a day, Google Workspace about 2,000).
- A code works for 10 minutes and only once. 5 wrong codes lock login for 15 minutes. A new code can be requested after 60 seconds, at most 5 an hour.
- An invite is valid for 7 days to take the test (`INVITE_VALID_DAYS`). **Resend invite email** on the dashboard gives 7 more days.
- One login at a time: logging in on another device logs the first one out, and the dashboard shows "Logged in from N different devices".
- While Gmail is not connected and you run `npm run dev`, the code is printed in the server terminal instead, for testing.

## Set up speech-to-text (Deepgram)

Create an account at https://deepgram.com (comes with free credit), create an API key, and set `DEEPGRAM_API_KEY` in `.env.local`. `DEEPGRAM_LANGUAGE=multi` handles English, Hindi and Hinglish.

## Set up AI grading

Two options. The app picks OpenRouter whenever `OPENROUTER_API_KEY` is set.

**For testing: OpenRouter.** Create a key at https://openrouter.ai/keys, add credit, and set `OPENROUTER_API_KEY` in `.env.local`. The default model is `anthropic/claude-opus-5.5` (the same Claude model as the final setup); set `OPENROUTER_MODEL=anthropic/claude-haiku-5.5` for cheaper test runs. Answer text passes through OpenRouter as well as the model provider, so test with dummy candidates.

**For real use: Claude directly.** Remove `OPENROUTER_API_KEY`, then either run `ant auth login` once on the machine that runs the app, or set `ANTHROPIC_API_KEY` (from https://platform.claude.com). The model is `claude-opus-5-5`; change it with `CLAUDE_MODEL`. If Claude declines a request, the API automatically retries it on a fallback model (`fallbacks: "default"`).

The dashboard shows which one is active, and each report says which model graded it.

Speech-to-text (Deepgram) is needed in both cases: OpenRouter only replaces the grading step.

## Question bank (dashboard)

Open **Question bank** in the dashboard menu.

- Every test (one per role) is a card. Open one to see every question with the correct answer marked (✓), per level and section. Search, add, edit or delete questions there.
- **Sections and settings**: test name, role, pass mark, chances, where the video section comes, reading time, the MCQ sections (name, seconds per question, how many are asked) and the levels.
- **+ New test for a role**: start empty, or copy another test's sections (and questions if you want).
- **✦ Make questions with AI**: upload a PDF, Word (.docx), Excel (.xlsx), CSV, text file or a photo, or paste text. Choose to *take the questions from the file* or to *write new questions like these*, for multiple choice or video. You check each suggested question (fix the answer, change the section, untick it) and only then add it. Nothing is added by itself.
  - It uses free AI models on OpenRouter (no cost): first `meta/muse-ember-1.1:free`, then `nvidia/nemotron-3.5-super-vl:free`, then `google/gemma-4-31b-it:free`, then `recursive/flint-v1.1:free`, each tried when the one before is busy. Change them with `OPENROUTER_QGEN_MODELS` in `.env.local`. Free models have daily limits.
  - PDFs and Word files are read on this computer, and only their text goes to the AI. A scanned PDF or a photo goes to the AI as a file; on OpenRouter that needs credit on the account.
- Changes apply to chances started afterwards; a chance already started keeps its questions. A test that candidates were invited with cannot be deleted. A deleted test's file is moved to `config/tests-deleted/`.

## Change the questions (by hand)

Each test is one file in `config/tests/` (for example `content-analyst.json`); the file name is the test's id. A new file appears in the invite form by itself.

- `title`, `role` (filled in as the role when inviting), `maxAttempts` (chances), `passPercent`.
- `sections`: in order, each with a `key`, a `name`, `seconds` per question and `count` (how many questions are drawn at random from that section's pool).
- `videoAfterSection`: the video section comes after this many sections (0 = first; the number of sections = last). `thinkSeconds`: reading time before each video answer.
- `levels`: one question set per chance (Level 1 for the first chance, Level 2 for the second, Level 3 for the third). Each level has `mcq` (a list of questions per section key: `q`, 4 `options`, `answer` = index of the right option, counted from 0) and `video` (each with the points to `cover`, `seconds` and the **expected points** the AI checks against).

In a question, lines after the first are shown as they are (useful for code or a small table). Options are shuffled, so do not write "All of the above". A pool can hold more questions than `count`; each chance then gets a random selection. The number of chances is never more than the number of levels. Changes apply to tests started after the change.

## Where data lives

- `data/app.db`: candidates, test chances, scores and AI reports (SQLite)
- `data/uploads/`: test recordings while they are uploading; each is deleted after it reaches Google Drive, and the dashboard then plays it from Drive

Back up the `data` folder. It is not committed to git.

## Notes

- The AI grade is an assistant, not the decision. It never sees the video picture, only the transcript and voice measurements, and is told not to mark down for accent or language.
- Candidates must accept a consent notice before starting.
- For production, host it on a server with a persistent disk (e.g. a small VPS or Railway/Render with a volume) and HTTPS; browsers only allow camera recording on HTTPS or localhost.
