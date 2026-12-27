// Progressive enhancement for ids.html: the page is complete without it.
document.addEventListener("DOMContentLoaded", () => {
    const form = document.querySelector("[data-fit-check]");
    if (form) {
        const result = form.querySelector(".fit-result");
        const outcomes = JSON.parse(form.querySelector("[data-outcomes]").textContent);
        const decide = () => {
            const answer = (name) => form.elements[name].value;
            if (answer("identity") === "no") return "identity";
            if (answer("differs") === "no") return "builtin";
            if (answer("same") === "no") return "routes";
            if (["identity", "differs", "same", "lookup"].some((name) => !answer(name))) return "pending";
            return answer("lookup") === "yes" ? "go" : "js";
        };
        const update = () => {
            const [title, detail] = outcomes[decide()];
            result.querySelector("strong").textContent = title;
            result.querySelector("span").textContent = detail;
        };
        form.addEventListener("change", update);
        form.addEventListener("submit", (event) => event.preventDefault());
        update();
    }

    const sim = document.querySelector("[data-sim]");
    if (sim) {
        const cases = JSON.parse(sim.querySelector("[data-cases]").textContent);
        const rows = Array.from(sim.querySelectorAll(".sim-steps li"));
        const buttons = Array.from(sim.querySelectorAll(".sim-controls button"));
        buttons.forEach((button) => button.addEventListener("click", () => {
            const selected = cases[button.dataset.case];
            buttons.forEach((other) => other.setAttribute("aria-pressed", String(other === button)));
            rows.forEach((row, index) => {
                const text = selected.steps[index];
                const last = selected.stop === index;
                row.className = last ? "stop" : text ? "" : "skip";
                row.querySelector("span").textContent = text || sim.dataset.skipped;
            });
            sim.querySelectorAll("[data-instance]").forEach((node) => {
                node.classList.toggle("hit", selected.hit.includes(node.dataset.instance));
            });
        }));
    }
});
