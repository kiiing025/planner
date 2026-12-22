# SemTrack – School Planner for iPhone

An offline app for USTP BSIT 3rd Year, 2nd Semester (Track 1: Network Design and Administration): **IT321, IT322, IT323 and IT325** (IT Elective 2 – Enterprise Networking, Security, and Automation). All are 3 units each, per the BSIT prospectus. It covers tasks, class schedule, reminders, notes, a focus timer, grades, Capstone milestones and weekly progress.

## 🔒 Privacy in one minute

| What | Where it lives | Who can see it |
|---|---|---|
| Your tasks, grades, notes, photos | **Only on your iPhone**, inside the app's storage | Only you |
| The app's code (these files) | GitHub Pages, so your iPhone can install it | Public, but it holds **no personal data** |

- The app has **no server, no account and no tracking**. Its security policy (CSP) blocks it from sending data to any other website.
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
1. **Schedule tab → +**: add your classes. You can pick several days at once.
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
- The app **rounds the computed percentage to a whole number** before looking up the grade, because the handbook only lists whole percentages. Your instructor's class record is the official grade.

## 📋 Attendance rules used (USTP Student Handbook 2023, Chapter 8)

Find it under **Schedule → Attendance**. Record **Absent**, **Late** or **Excused** for each subject.

- **D/F (Dropped with Failure)** happens when your absences are **more than 17% of the subject's contact hours**, or after **3 consecutive weeks** of unexcused absences.
- **Contact hours** = your weekly class hours from the Schedule × **18 weeks** (the handbook says a semester has at least 18 weeks; you can change this in Settings). Example: a 3-hour class once a week = 54 h, so the limit is 9.2 h, which is about 3 meetings.
- **Late** = arriving after 25% of the class period has passed. **3 lates = 1 absence.**
- **Excused** (illness with a medical certificate, calamity, approved university activity) is **not counted** by default. Turn on *Count excused absences* in Settings if your instructor counts them.
- The card turns **yellow** after you've used 60% of the allowance and **red** at the limit. Home shows an **Attendance warning** too.
- Add every class to your **Schedule** first, or the app can't work out the limit.

---

## ⏰ How reminders work on iPhone

- **In-app alerts and notifications** appear before deadlines (24 hours and 1 hour before, adjustable) **while the app is open or was used recently**. Web apps on iPhone can't run in the background.
- **For alarms that always go off:** open a task and tap **📅 Add to iPhone Calendar**. This adds an event with alarms 1 day and 1 hour before the deadline. *(If your Calendar syncs with iCloud, that event is stored in iCloud too.)*
- The app icon shows a **badge** with the number of overdue tasks and tasks due today, once notifications are allowed.

---

## 🔄 Updating the app later

If you change any file:
1. Open `sw.js` and bump the version: `semtrack-v1` → `semtrack-v2`.
2. Upload the changed files to the same GitHub repository.
3. Open the app on iPhone **twice**. The first open downloads the update and the second one uses it.

Your data is not affected by updates.

## 💻 Test on the laptop (optional)

In PowerShell, inside the `semtrack` folder:

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://localhost:8000. Data entered on the laptop stays in the laptop's browser and is separate from the iPhone.

---

## Features

- **Home:** greeting, study streak, overdue and due-soon alerts, today's classes (NOW / NEXT), up-next tasks, weekly stats, per-subject progress, Capstone progress
- **Tasks:** add, edit and complete tasks with subject, type, priority, due date and notes; grouped as Overdue / Today / Tomorrow / This week / Later; filter by subject
- **Schedule:** Today and Week views; add one class on several days at once
- **Schedule → Attendance:** absences, lates and excused absences per subject, with warnings before the USTP 17% / 3-week D/F limits
- **Progress → Grades:** weighted grades per period and overall, editable components and weights, 1.00–5.00 display (or percentage), pass/fail color
- **Progress → Capstone:** IT321 milestone checklist (title proposal → chapters → defense), editable
- **Progress → Report:** tasks done, focus time, on-time rate, streaks, 7-day chart, per-subject breakdown, change from last week
- **Notes:** per-subject notes with whiteboard photos (compressed to save space)
- **Focus timer:** Pomodoro with subject tracking, logged into your progress
- **Settings:** theme (auto, light or dark), subjects and colors, grading setup, timer lengths, reminder timing, PIN lock
- **Backup & restore:** export everything to one file and restore it later or on a new phone
