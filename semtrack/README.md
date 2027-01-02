# SemTrack – School Planner for iPhone

An offline app for USTP BSIT 3rd Year, 2nd Semester (Track 1: Network Design and Administration): **IT321, IT322, IT323 and IT325** (IT Elective 2 – Enterprise Networking, Security, and Automation). All are 3 units each, per the BSIT prospectus. It covers tasks, class schedule, reminders, notes, a focus timer, grades, a Capstone toolkit (chapters, consultations, defense countdown), an offline Capstone guide based on the CITC manuscript guidelines, and weekly progress.

## 🔒 Privacy in one minute

| What | Where it lives | Who can see it |
|---|---|---|
| Your tasks, grades, notes, photos | **Only on your iPhone**, inside the app's storage | Only you |
| The app's code (these files) | GitHub Pages, so your iPhone can install it | Public, but it holds **no personal data** |

- The app has **no server, no account and no tracking**. Its security policy (CSP) blocks it from sending data to any other website.
- The only exception is the optional **Google Classroom sync** (off until you set it up). It may only *read* from `classroom.googleapis.com`; nothing from SemTrack is sent there. See [CLASSROOM-SETUP.md](CLASSROOM-SETUP.md).
- Data does **not** sync between devices.
- ⚠️ If you delete the Home Screen app or clear Safari's website data, your data is erased. Use **More → Backup & restore → Export** regularly and keep the file in a private place.

---

## 📲 Put it on your iPhone (about 10 minutes, one time only)

iPhone apps can't be installed from a laptop without a Mac, so the app files need a free HTTPS host. **GitHub Pages** works well.

### 1. Upload the files to GitHub (on your laptop)
1. Go to **github.com** and sign in or create a free account.
2. Click **+ → New repository**.
   - Name: anything, for example `planner` (a plain name is less noticeable)
   - Visibility: **Public** (free GitHub Pages needs this; only the code is public, not your data)
   - Click **Create repository**.
3. Click **uploading an existing file**.
4. Drag in **everything inside the `semtrack` folder**: `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest` and the **`icons` folder**.
5. Click **Commit changes**.

### 2. Turn on GitHub Pages
1. In the repository, go to **Settings → Pages**.
2. Under *Build and deployment*, set Source to **Deploy from a branch**, Branch to **main** and folder to **/ (root)**, then click **Save**.
3. Wait 1–2 minutes and refresh. Your link appears, for example:
   `https://YOUR-USERNAME.github.io/planner/`

### 3. Install on iPhone
1. Open the link in **Safari**. It must be Safari, not Chrome.
2. Tap the **Share** button (the square with an arrow), then **Add to Home Screen**, then **Add**.
3. From now on, **always open SemTrack from the Home Screen icon**. It works offline, even in airplane mode.

### 4. Recommended first steps in the app
1. **Classes tab → Week → +**: add your classes. You can pick several days at once.
2. **Progress → Grades →** tap a subject **→ Edit weights**: enter how each instructor computes the grade, and pick the final grade formula (⅓ Midterm + ⅔ Final, or ½ + ½) that was agreed in class.
3. **More → Settings → Subjects**: check the **units** of each subject (default is 3). They're used for the GPA.
4. **More → Settings**:
   - Grades show on the **1.00–5.00** scale by default. Switch to Percentage or Both if you prefer
   - Turn on **notifications** (needs iOS 16.4+ and the Home Screen app)
   - Optionally set a **PIN lock**

---

## 🎓 Grading rules used (USTP Student Handbook 2023)

| Grade | % | Description |
|---|---|---|
| 1.00 | 97–100 | Excellent |
| 1.25 | 94–96 | |
| 1.50 | 91–93 | Very Good |
| 1.75 | 88–90 | |
| 2.00 | 85–87 | Above Average |
| 2.25 | 82–84 | |
| 2.50 | 79–81 | Average |
| 2.75 | 76–78 | |
| 3.00 | 75 | Passing |
| 3.25 | 72–74 | Conditional |
| 3.50 | 69–71 | Conditional |
| 3.75 | 66–68 | Failed |
| 4.00 | 65 | Failed |
| 5.00 | 64 and below | Failed |

- **Periods:** Midterm and Final (Ch. 14). Final grade = **⅓ Midterm + ⅔ Final** by default, or **½ + ½** if your instructor's final exam covers only topics after the midterm. You can set this per subject.
- **GPA** = sum of (grade × units) ÷ total units (Ch. 18).
- **Dean's List load rule:** units enrolled must be at least **85% of the prescribed load** and not below 6 units. The BSIT prospectus load for 3rd Year 2nd Semester is **21 units**, so you need 18 (change it in Settings → Prescribed load). The handbook makes an exception if you've already passed the other subjects for that semester.
- **Dean's List:** GPA of 1.75 or better with no failing grade. **First Honor** 1.00–1.25, **Second** 1.26–1.50, **Third** 1.51–1.75. The app counts any grade below 3.00 (including Conditional) as blocking the Dean's List.
- **"What do I need?" calculator:** open a subject in Progress → Grades and tap **🎯 What do I need?** (or the 🎯 line on the subject card). Pick a target grade (1.00–3.00) to see the average you need on the work that has no scores yet. Parts with scores are assumed to stay at their current average. The app uses the handbook's rounding, so 1.75 needs 87.5% overall (rounds to 88). Drag the **What if…** slider to see the final grade for any score.
- The app **rounds the computed percentage to a whole number** before looking up the grade, because the handbook only lists whole percentages. Your instructor's class record is the official grade.

## 📋 Attendance rules used (USTP Student Handbook 2023, Chapter 8)

Find it under **Classes → Attendance**. Record **Absent**, **Late** or **Excused** for each subject.

- **D/F (Dropped with Failure)** happens when your absences are **more than 17% of the subject's contact hours**, or after **3 consecutive weeks** of unexcused absences.
- **Contact hours** = your weekly class hours from Classes → Week × **18 weeks** (the handbook says a semester has at least 18 weeks; you can change this in Settings). Example: a 3-hour class once a week = 54 h, so the limit is 9.2 h, which is about 3 meetings.
- **Late** = arriving after 25% of the class period has passed. **3 lates = 1 absence.**
- **Excused** (illness with a medical certificate, calamity, approved university activity) is **not counted** by default. Turn on *Count excused absences* in Settings if your instructor counts them.
- The card turns **yellow** after you've used 60% of the allowance and **red** at the limit. Home shows an **Attendance warning** too.
- Add every class to **Classes → Week** first, or the app can't work out the limit.

---

## ⏰ How reminders work on iPhone

- **In-app alerts and notifications** appear before deadlines (24 hours and 1 hour before, adjustable) **while the app is open or was used recently**. Web apps on iPhone can't run in the background.
- **For alarms that always go off:** open a task and tap **📅 Add to iPhone Calendar**. This adds an event with alarms 1 day and 1 hour before the deadline. *(If your Calendar syncs with iCloud, that event is stored in iCloud too.)*
- The app icon shows a **badge** with the number of overdue tasks and tasks due today, once notifications are allowed.

---

## 🔄 Updating the app later

If you change any file:
1. Open `sw.js` and bump the version, e.g. `semtrack-v21` → `semtrack-v22`. Also change `APP_VERSION` at the top of `app.js` to match (`1.22`).
2. Upload the changed files to the same folder in the GitHub repository.
3. Wait about a minute, then open the app on iPhone with internet on. It checks for updates each time it comes on screen and refreshes itself within a few seconds (it waits if a form is open).

If an iPhone is still on a version from before automatic updates (v1 or v2), swipe the app away in the app switcher and reopen it, twice.

Your data is not affected by updates.

**To check which version your iPhone has:** open More and look at the bottom line, e.g. *SemTrack v1.21*. The last number matches the `semtrack-v21` cache in `sw.js`.

## 💻 Test on the laptop (optional)

In PowerShell, inside the `semtrack` folder:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://localhost:8000. Data entered on the laptop stays in the laptop's browser and is separate from the iPhone.

---

## 🏫 Google Classroom sync (optional)

Imports assignments, quizzes and due dates from your Classroom classes as tasks, marks them done when you turn them in, and collects recent announcements in an inbox so you can turn them into tasks. Setup takes about 15 minutes, once: see **[CLASSROOM-SETUP.md](CLASSROOM-SETUP.md)**.

## 🎨 Look and feel (v1.16)

- **Logo (v1.20):** a line-drawn Capricorn goat with a diamond between its horns that doubles as a graduation cap, white on black. On launch the goat assembles itself and the cap drops onto its head.
- **Home sky:** the top of Home is a sky that follows the time of day (blue morning and midday, pink-orange evening, deep navy night). It shows your next class, a one-line summary of your week, a progress bar of this week's tasks, GPA and focus tiles, and a strip with the room, streak and classes today.
- **Semester arc:** a sun moves along an arc from START to FINALS and shows which week you're in. Set the start date in More → Settings → Attendance.
- **This week panel:** a dark card with a notched tab: tasks done, focus time, classes and overdue. Each row opens its page.
- **Charts (Progress → Report):** orange bars for focus time in the last 7 days, and a smooth line of tasks done per week for the last 8 weeks.
- **Style:** small monospace labels with big numbers, frosted cards, black buttons, a yellow segmented control. Back buttons say where they go, sub-pages slide in, and sheets spring up.
- **The + sheet** grows out of the + button like a bubble while the page behind tucks back; the fields spring in one by one. Swipe the sheet down (or flick it) to close it; a short slow drag springs back.
- **No zooming:** double-tap and pinch zoom are turned off so the app stays fixed like a native app. To magnify anything, use iPhone Settings → Accessibility → Zoom.
- If iPhone **Reduce Motion** is on, the animations are turned off.

## Features

- **Today (Home):** greeting and study streak; one **Needs attention** card that appears only when something needs you (overdue, due within 24 hours, defense within 30 days, Classroom announcements, attendance warnings, backup reminder); today's classes (NOW / NEXT); up next with a focus-session link; and a row of class chips that open each class. Weekly stats live in Progress → Report.
- **More:** grouped into Study (notes, focus timer, resources, networking tools), Connected (Google Classroom) and App (settings, backup, privacy).
- **Tasks:** add, edit and complete tasks with subject, type, priority, due date and notes; grouped as Overdue / Today / Tomorrow / This week / Later; filter by subject
- **Classes → Today / Week:** timetable views; add one class on several days at once
- **Classes → Attendance:** absences, lates and excused absences per subject, with warnings before the USTP 17% / 3-week D/F limits
- **Progress → Grades:** weighted grades per period and overall, editable components and weights, 1.00–5.00 display (or percentage), pass/fail color
- **Classes tab (Google Classroom style):** a colored banner card per subject showing the instructor, next meeting (● when it's happening now), the next item due, overdue/to-do count and current grade. The tab also holds **Today**, **Week** and **Attendance**, which used to be the Schedule tab.
  - **Tap a class** to open its page: a banner with Classroom and group chat buttons, then **Stream** (upcoming work, Classroom announcements, attendance, notes, and shortcuts to the Capstone toolkit, Networking tools and Study resources), **Classwork** (overdue / this week / later / done), **Grades** (grade, goal and scores) and **Info** (instructor, contact, consultation hours, schedule, links). The **+** button adds a task, or a score on Grades, for that class.
  - The Classroom link fills in automatically from Classroom sync; room and time come from Classes → Week.
- **More → Networking tools (IT325):**
  - **Subnet calc:** type `192.168.10.77/26` or `192.168.10.77 255.255.255.192`, or tap a /prefix chip. It shows the network, first and last usable host, broadcast, usable hosts, mask, wildcard (for ACLs and OSPF), class and private/public, the binary with the network bits highlighted, and the block-size steps to work it out by hand.
  - **Practice:** endless random subnetting questions (network, broadcast, first and last host, hosts per prefix, mask, wildcard, smallest subnet for N hosts). Each answer comes with the worked steps, and score and streak are tracked.
  - **Flashcards:** 69 built-in cards for ENSA topics (OSPF, security, ACLs, NAT, WAN & VPN, QoS, network management, design and troubleshooting, virtualization, automation), plus your own cards. Spaced review: cards you know come back after 1, 3, 7, 14, then 30 days; missed cards come back right away.
- **Progress → Capstone toolkit (IT321)**, split into three tabs: **Overview** (project, quick numbers, guide tip, dates, milestones), **Chapters** and **Consults**. A number on a tab means revisions to fix; **!** means it's been over 14 days since your last consultation. The numbers on Overview open the matching tab.
  - **Project card:** title, adviser and group members, with an overall manuscript % based on chapter status.
  - **Defense & key dates:** title or proposal defense, manuscript deadlines and similar. The next one shows as a big countdown on Today and in the Capstone tab. In-app reminders fire 7 days, 1 day and 2 hours before, and each date can go to iPhone Calendar with alarms.
  - **Chapters:** status Not started → Writing draft → With adviser → Revising → Approved, plus a checklist of revision notes per chapter to tick off as you fix them. It shows how long a chapter has been with your adviser.
  - **Consultation log:** date, who (adviser, panel…), the chapter, and the feedback. Action items, one per line, become IT321 tasks with a due date and can also become revision notes on the chapter. Ticking the task or the note ticks both. You get a warning when your last consultation was more than 14 days ago.
  - **Milestones:** the original checklist (title proposal → chapters → defense), still editable. It's folded at the bottom of Overview and shows your progress and next milestone; tap to open it.
- **Capstone guide (IT321)**, under Capstone, the IT321 class page and More → Study. It works fully offline, so you still have advice without an AI tool:
  - **Roadmap:** the usual Capstone 1 timeline, forming a group, choosing a title (with Track 1 network project ideas), title defense, consultations, finding sources, writing tips, CITC's AI rules, and revisions.
  - **Chapters:** what goes into Chapter I (CITC's required sections), II and III, the diagrams panels expect, and what to include in a network-focused capstone, each with a checklist.
  - **CITC format:** a summary of the CITC *Formatting and Submission Guidelines* (3rd edition): paper and margins, headings, preliminary pages, abstract, tables, figures, equations, page numbers, appendices, APA 7 citations, the 30% similarity limit, the AI Disclosure Certificate, the hardbound copy, IP ownership, and a format check to run before printing. Rules from the guidelines are tagged 📘 with their section; everything else is general advice. If your adviser or the department gives a newer template, follow that.
  - **Defense:** a random panel question drill (24 common questions with answer tips), presentation prep, a defense-day checklist, and how to answer the panel.
  - **Stuck?:** what to do when your adviser isn't replying, a groupmate isn't contributing, your title is rejected, you can't find studies, you fell behind, and more.
  - **Calculators:** Slovin's sample size (with the worked formula), Likert weighted mean with interpretation, the overall mean of several items, and the 5-point interpretation scale.
  - Search across all topics; checklist ticks are saved and included in backups. The Capstone page shows a tip for your next unfinished milestone.
- **Progress → Report:** tasks done, focus time, on-time rate, streaks, 7-day chart, per-subject breakdown, change from last week
- **Notes:** per-subject notes with whiteboard photos (compressed to save space)
- **Focus timer:** Pomodoro with subject tracking, logged into your progress
- **Settings:** theme (auto, light or dark), subjects and colors, grading setup, timer lengths, reminder timing, PIN lock
- **Backup & restore:** export everything to one file and restore it later or on a new phone
