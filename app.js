"use strict";

const byId = id => document.getElementById(id);
const lessons = course.flatMap(([group, rows]) => rows.map(
  ([id, title, intro, task, example, criteria, hints]) =>
    ({ id, title, intro, task, example, criteria, hints, group })
));
const storageKey = "shellworks-reports-v1";
const reports = new Map();
const openHints = new Map();
const local = ["127.0.0.1", "localhost", "[::1]"].includes(location.hostname);
if (local) {
  byId("download-workshop").hidden = true;
  byId("run").textContent = "Run checks";
  byId("checker-help").hidden = false;
  byId("check-help").textContent = "Save your edits, then run this lesson's checks.";
}
let current = lessons[0];
let activeTab = "instructions";
let running = false;

function node(tag, content, className) {
  const element = document.createElement(tag);
  if (content !== undefined) element.textContent = content;
  if (className) element.className = className;
  return element;
}

function rich(element, text) {
  text.split("~").forEach((piece, index) => {
    element.append(index % 2 ? node("code", piece) : document.createTextNode(piece));
  });
  return element;
}

function addReport(report) {
  const valid = report && report.format === "shellworks/v1" &&
    lessons.some(lesson => lesson.id === report.lesson) &&
    Array.isArray(report.cases) && report.cases.length === 3 &&
    report.cases.every(item => item && typeof item.name === "string" &&
      typeof item.ok === "boolean" && typeof item.detail === "string");
  if (!valid) throw new Error("This file is not a Shellworks check report.");
  reports.set(report.lesson, report);
}

try {
  for (const report of JSON.parse(localStorage.getItem(storageKey) || "[]")) addReport(report);
} catch {
  // The classroom remains available when browser storage is unavailable.
}

function saveProgress() {
  try { localStorage.setItem(storageKey, JSON.stringify([...reports.values()])); }
  catch { /* Progress remains available for the open tab. */ }
}

function passed(lesson) {
  return reports.get(lesson.id)?.cases.every(item => item.ok) ?? false;
}

function renderCurriculum() {
  const curriculum = byId("curriculum");
  const priorFocus = curriculum.contains(document.activeElement) ? document.activeElement.hash : "";
  curriculum.replaceChildren();
  course.forEach(([group, rows]) => {
    const section = node("section", undefined, "nav-group");
    section.append(node("h3", group));
    rows.forEach(([id, title]) => {
      const lesson = lessons.find(item => item.id === id);
      const number = lessons.indexOf(lesson) + 1;
      const link = node("a", undefined, "nav-link");
      link.href = "#" + id;
      if (current.id === id) link.setAttribute("aria-current", "page");
      link.append(node("span", String(number).padStart(2, "0"), "nav-num"), node("span", title));
      if (passed(lesson)) {
        const icon = node("span", "✓", "passed-icon");
        icon.setAttribute("aria-label", "Passed");
        link.append(icon);
      }
      section.append(link);
    });
    curriculum.append(section);
  });
  const count = lessons.filter(passed).length;
  byId("progress-label").textContent = count + " of " + lessons.length + " lessons passed";
  byId("progress").max = lessons.length;
  byId("progress").value = count;
  if (priorFocus) [...curriculum.querySelectorAll("a")].find(link => link.hash === priorFocus)?.focus();
}

function renderLesson() {
  const lesson = current;
  const index = lessons.indexOf(lesson);
  const main = byId("lesson");
  const heading = node("h1", String(index + 1).padStart(2, "0") + " " + lesson.title);
  heading.tabIndex = -1;
  const shortcut = node("button", "Go to checks", "outline mobile-check");
  shortcut.type = "button";
  shortcut.onclick = () => {
    byId("run").focus({ preventScroll: true });
    byId("check-title").scrollIntoView({ block: "start" });
  };

  const tabs = node("div", undefined, "tabs");
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", "Lesson content");
  for (const [id, title] of [["instructions", "Instructions"], ["tests", "Test cases"]]) {
    const button = node("button", title);
    button.id = "tab-" + id;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(activeTab === id));
    button.setAttribute("aria-controls", "lesson-panel");
    button.tabIndex = activeTab === id ? 0 : -1;
    button.onclick = () => switchTab(id);
    button.onkeydown = event => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const next = event.key === "Home" ? "instructions" : event.key === "End" ? "tests" :
          id === "tests" ? "instructions" : "tests";
        switchTab(next);
      }
    };
    tabs.append(button);
  }

  const panel = node("section", undefined, "lesson-content");
  panel.id = "lesson-panel";
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", "tab-" + activeTab);
  panel.tabIndex = 0;
  if (activeTab === "instructions") {
    const terminal = node("div", undefined, "terminal");
    const example = node("pre", lesson.example);
    if (lesson.id === "prompt") {
      const cursor = node("span", undefined, "cursor");
      cursor.setAttribute("aria-hidden", "true");
      example.append(cursor);
    }
    terminal.append(example);
    panel.append(node("h2", "Task"));
    if (lesson.id !== "prompt") panel.append(node("p", lesson.intro));
    panel.append(rich(node("p"), lesson.task), node("h2", "Expected terminal"), terminal);
  } else {
    const list = node("ol", undefined, "test-list");
    checkCases[lesson.id].forEach(title => list.append(node("li", title)));
    panel.append(node("h2", "What the checker verifies"),
      node("p", "Each case runs your shell in a fresh temporary directory. Failures show the expected behavior and the output the checker captured."),
      list);
    const criteria = node("ul", undefined, "criteria");
    lesson.criteria.forEach(item => criteria.append(rich(node("li"), item)));
    panel.append(node("h2", "Acceptance criteria"), criteria);
  }

  const footer = byId("lesson-navigation");
  const back = node(index ? "a" : "button", "Previous lesson", "outline");
  if (index) back.href = "#" + lessons[index - 1].id;
  else back.disabled = true;
  const next = node(index === lessons.length - 1 ? "button" : "a", "Next lesson", "outline next");
  if (index < lessons.length - 1) next.href = "#" + lessons[index + 1].id;
  else next.disabled = true;
  footer.replaceChildren(back, next);
  main.replaceChildren(heading, shortcut, tabs, panel, byId("lesson-support"));
}

function switchTab(id) {
  activeTab = id;
  renderLesson();
  byId("tab-" + id).focus();
}

function renderHints() {
  const container = byId("hints");
  const state = openHints.get(current.id) || new Set();
  openHints.set(current.id, state);
  container.replaceChildren();
  current.hints.forEach((hint, index) => {
    const separator = hint.indexOf("|");
    const details = node("details", undefined, "hint");
    const summary = node("summary");
    summary.append(node("span", String(index + 1).padStart(2, "0"), "hint-no"),
      node("span", hint.slice(0, separator)));
    details.open = state.has(index);
    details.ontoggle = () => { if (details.open) state.add(index); else state.delete(index); };
    details.append(summary, rich(node("div", undefined, "hint-body"), hint.slice(separator + 1)));
    container.append(details);
  });
}

function renderResults(animate = false) {
  const output = byId("results");
  output.classList.toggle("fresh-results", animate);
  output.replaceChildren();
  const report = reports.get(current.id);
  byId("check-start").hidden = Boolean(report);
  if (!report) return;
  const count = report.cases.filter(item => item.ok).length;
  const summary = node("strong", count + " of " + report.cases.length + " checks passed", "result-summary");
  output.append(summary);
  for (const item of report.cases) {
    const row = node(item.detail ? "details" : "div", undefined, "case-result");
    const title = node(item.detail ? "summary" : "div", undefined, "case-title");
    const icon = node("span", item.ok ? "✓" : "✕", item.ok ? "good" : "bad");
    icon.setAttribute("aria-hidden", "true");
    title.append(icon, node("span", item.ok ? "Passed: " : "Failed: ", "sr-only"), node("span", item.name));
    row.append(title);
    if (item.detail) row.append(node("pre", item.detail));
    output.append(row);
  }
  if (typeof report.build_output === "string" && report.build_output) {
    const warnings = node("details", undefined, "case-result");
    warnings.append(node("summary", "Compiler output"), node("pre", report.build_output));
    output.append(warnings);
  }
}

function setLessonMenu(open) {
  byId("menu").setAttribute("aria-expanded", String(open));
  byId("sidebar").hidden = !open;
  if (open) {
    const active = byId("curriculum").querySelector('[aria-current="page"]');
    active?.focus();
    active?.scrollIntoView({ block: "nearest" });
  }
}

function navigate(focus) {
  current = lessons.find(lesson => "#" + lesson.id === location.hash) || lessons[0];
  activeTab = "instructions";
  setLessonMenu(false);
  byId("hint-section").open = false;
  const solution = byId("solution");
  solution.open = false;
  solution.hidden = !referenceSolutions[current.id];
  byId("solution-code").textContent = "";
  byId("solution-note").textContent = "";
  renderCurriculum();
  renderLesson();
  renderHints();
  renderResults();
  if (focus) {
    window.scrollTo(0, 0);
    document.querySelector("h1").focus({ preventScroll: true });
  }
}

function openSetup() {
  byId("cli-command").textContent = "python3 check.py --lesson " + current.id + " --report shellworks-report.json";
  byId("setup-status").textContent = "";
  if (!byId("setup").open) byId("setup").showModal();
}

async function runChecks() {
  if (!local) { openSetup(); return; }
  if (running) return;
  const lesson = current;
  running = true;
  const button = byId("run");
  button.setAttribute("aria-disabled", "true");
  button.textContent = "Checking…";
  byId("results").classList.remove("fresh-results");
  byId("results").setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/check/" + encodeURIComponent(lesson.id), {
      method: "POST", headers: { "X-Shellworks-Check": "1" }
    });
    if (response.status === 404 || response.status === 501) {
      openSetup();
      return;
    }
    const report = await response.json();
    if (response.status === 422) {
      if (current.id === lesson.id) {
        const failure = node("div", undefined, "case-result");
        failure.append(node("strong", report.error, "bad"));
        if (report.diagnostics) failure.append(node("pre", report.diagnostics));
        byId("results").replaceChildren(failure);
      }
      return;
    }
    if (!response.ok) throw new Error(report.error || "The local checker could not run.");
    addReport(report);
    saveProgress();
    renderCurriculum();
    renderResults(current.id === lesson.id);
  } catch (error) {
    if (current.id === lesson.id) byId("results").replaceChildren(node("p", error.message, "bad"));
  } finally {
    running = false;
    button.removeAttribute("aria-disabled");
    button.textContent = "Run checks";
    byId("results").removeAttribute("aria-busy");
  }
}

document.querySelectorAll("[data-setup]").forEach(button => { button.onclick = () => openSetup(); });
byId("close").onclick = () => byId("setup").close();
byId("run").onclick = runChecks;
byId("menu").onclick = () => setLessonMenu(byId("sidebar").hidden);
document.addEventListener("click", event => {
  if (!event.target.closest(".lesson-menu") && !byId("sidebar").hidden) setLessonMenu(false);
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !byId("sidebar").hidden) {
    setLessonMenu(false);
    byId("menu").focus();
  }
});
byId("curriculum").addEventListener("click", event => {
  if (location.hash === event.target.closest("a")?.hash) {
    setLessonMenu(false);
    byId("menu").focus();
  }
});

const themeKey = "shellworks-theme";
function setTheme(dark) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  byId("theme").setAttribute("aria-pressed", String(dark));
}
try { setTheme(localStorage.getItem(themeKey) === "dark"); }
catch { setTheme(false); }
byId("theme").onclick = () => {
  const dark = document.documentElement.dataset.theme !== "dark";
  setTheme(dark);
  try { localStorage.setItem(themeKey, dark ? "dark" : "light"); }
  catch { /* The toggle still works in the current tab. */ }
};

byId("solution").ontoggle = event => {
  const open = event.target.open;
  const solution = referenceSolutions[current.id];
  event.target.querySelector("summary").textContent = open ? "Hide ideal solution" : "Reveal ideal solution";
  byId("solution-note").textContent = open && solution ? solution.note : "";
  byId("solution-code").textContent = open && solution ? solution.code : "";
};

async function copyCommand(id) {
  try {
    await navigator.clipboard.writeText(byId(id).textContent);
    byId("setup-status").textContent = "Command copied.";
  } catch {
    byId("setup-status").textContent = "Select the command above to copy it.";
  }
}
byId("copy-local").onclick = () => copyCommand("local-command");
byId("copy-cli").onclick = () => copyCommand("cli-command");
byId("report").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    if (file.size > 200000) throw new Error("The selected report is too large.");
    const report = JSON.parse(await file.text());
    addReport(report);
    saveProgress();
    byId("setup").close();
    if (report.lesson !== current.id) {
      location.hash = report.lesson;
    } else {
      renderCurriculum();
      renderResults(true);
      byId("results").scrollIntoView({ block: "nearest" });
    }
  } catch (error) {
    byId("setup-status").textContent = error.message;
  } finally {
    event.target.value = "";
  }
};

window.addEventListener("hashchange", () => navigate(true));
navigate(false);
