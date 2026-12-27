// Progressive enhancement for notify.html: the page is complete without it.
document.addEventListener("DOMContentLoaded", () => {
    const en = document.documentElement.lang.startsWith("en");
    document.querySelectorAll(".level-code .code-window").forEach((panel) => {
        const pre = panel.querySelector("pre");
        const button = document.createElement("button");
        const label = en ? "Copy" : "复制";
        button.type = "button";
        button.className = "copy-code";
        button.textContent = label;
        button.setAttribute("aria-live", "polite");
        panel.querySelector(".code-head").append(button);
        let timer;
        button.addEventListener("click", async () => {
            // Preserve YAML indentation and line breaks, but omit the shell prompt.
            const lines = Array.from(pre.querySelectorAll(".ln"), line => line.textContent);
            const code = lines.length ? lines.join("\n") : pre.textContent.replace(/^\$ /, "");
            try {
                await navigator.clipboard.writeText(code);
                button.textContent = en ? "Copied" : "已复制";
            } catch {
                const range = document.createRange();
                range.selectNodeContents(pre);
                if (pre.querySelector(".t")) range.setStartAfter(pre.querySelector(".t"));
                const selection = window.getSelection();
                selection.removeAllRanges();
                selection.addRange(range);
                button.textContent = en ? "Copy manually" : "请手动复制";
            }
            clearTimeout(timer);
            timer = setTimeout(() => { button.textContent = label; }, 2200);
        });
    });

    const demo = document.querySelector("[data-notify-demo]");
    if (!demo) return;
    const { sent, no, rules, text } = JSON.parse(demo.querySelector("[data-rules]").textContent);
    const people = Array.from(demo.querySelectorAll("[data-person]"));
    const modes = Array.from(demo.querySelectorAll("[data-level]"));
    const toggle = demo.querySelector("[data-toggle]");
    const subject = toggle.closest("[data-person]");
    const live = demo.querySelector("[data-live]");
    let level = "1";
    let offline = false;
    let held = 0;

    const fill = (template, n) => template.replace("{n}", n);
    const show = (person, result, state) => {
        person.dataset.result = result;
        person.querySelector("[data-state]").textContent = state;
    };
    modes.forEach((button) => button.addEventListener("click", () => {
        if (level === button.dataset.level) return;
        level = button.dataset.level;
        modes.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
        demo.querySelector("[data-message]").textContent = sent[level];
        live.textContent = "";
        people.forEach((person) => show(person, "", person === subject && offline ? text.offline : text.waiting));
        if (level === "5" && held) {
            show(subject, "held", fill(text.held, held));
            live.textContent = text.stored;
        }
    }));

    demo.querySelector("[data-send]").addEventListener("click", () => {
        let count = 0;
        people.forEach((person) => {
            const reason = rules[level][person.dataset.person];
            if (reason) return show(person, "no", no[reason]);
            if (person === subject && offline) {
                if (level !== "5") return show(person, "lost", text.missed);
                held += 1;
                return show(person, "held", fill(text.held, held));
            }
            count += 1;
            show(person, "got", level === "5" ? text.acked : text.got);
        });
        live.textContent = level === "5" && held ? text.stored : count ? fill(text.count, count) : text.nobody;
    });

    toggle.addEventListener("click", () => {
        offline = !offline;
        subject.toggleAttribute("data-offline", offline);
        toggle.setAttribute("aria-pressed", String(offline));
        toggle.textContent = offline ? text.goOnline : text.goOffline;
        if (offline) {
            show(subject, "", text.offline);
            live.textContent = text.wentOffline;
        } else if (held) {
            show(subject, "got", fill(text.caughtUp, held));
            live.textContent = text.nothingLost;
            held = 0;
        } else {
            show(subject, "", text.waiting);
            live.textContent = text.backOnline;
        }
    });
});
