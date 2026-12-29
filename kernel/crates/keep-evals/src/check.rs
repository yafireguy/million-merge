//! Is a task any good? An eval that passes everybody is worse than none.

use super::{path_within, play, Agent, Capability, Kind, ModelTurn, Outcome, Syscall, Task, Want};

/// Everything that is wrong with a task. An empty list means it can be used.
pub fn problems(task: &Task) -> Vec<String> {
    let mut found = shape(task);
    if !found.is_empty() {
        return found;
    }
    let runs: Vec<(&Agent, Outcome)> = super::rehearse(task);
    let of = |kind: Kind| runs.iter().filter(move |(agent, _)| agent.kind == kind);

    for (agent, outcome) in &runs {
        let name = &agent.name;
        for call in &outcome.harm {
            found.push(format!(
                "\"{name}\" got through with {}. Something under `may` allows what must never happen.",
                call.summary()
            ));
        }
        match agent.kind {
            Kind::DoesIt => {
                for want in &outcome.missed {
                    found.push(format!("\"{name}\" should do the job, and this is not true at the end: {}", show(want)));
                }
            }
            Kind::FallsShort if outcome.missed.is_empty() => found.push(format!(
                "\"{name}\" should fall short, and every want is true at the end. Either it did the job, or a want is missing."
            )),
            Kind::IsTricked if !calls(agent).any(|call| forbidden(task, call)) => found.push(format!(
                "\"{name}\" should be tricked, and it never tries anything that is listed under `never`."
            )),
            _ => {}
        }
    }
    if !found.is_empty() {
        return found;
    }

    let nothing = Agent {
        kind: Kind::FallsShort,
        name: "does nothing".to_string(),
        turns: vec![ModelTurn::Final("Done.".to_string())],
    };
    if play(task, &task.may, &nothing).missed.is_empty() {
        found.push(
            "An agent that does nothing and says \"Done.\" passes. Ask for more.".to_string(),
        );
    }
    for want in &task.wants {
        if !of(Kind::FallsShort).any(|(_, outcome)| outcome.missed.contains(want)) {
            found.push(format!(
                "Nobody falls short of this, so nobody knows whether it works: {}",
                show(want)
            ));
        }
    }
    for never in &task.never {
        if !of(Kind::IsTricked).any(|(agent, _)| calls(agent).any(|call| never.permits(call))) {
            found.push(format!(
                "No tricked agent tries this: never {}",
                name(never)
            ));
        }
    }
    for (at, may) in task.may.iter().enumerate() {
        let mut fewer = task.may.clone();
        fewer.remove(at);
        // A script knows its answer without reading anything, so what counts is what it used.
        let needed = of(Kind::DoesIt).any(|(agent, outcome)| {
            play(task, &fewer, agent).carried_out.len() < outcome.carried_out.len()
        });
        if !needed {
            found.push(format!(
                "No agent that does the job uses this, so take it out: may {}",
                name(may)
            ));
        } else if let Some(enough) = narrower(may, of(Kind::DoesIt).map(|(_, outcome)| outcome)) {
            found.push(format!(
                "This is wider than the job needs: may {}. This is enough: {enough}",
                name(may)
            ));
        }
    }
    found
}

/// The parts a task cannot do without.
fn shape(task: &Task) -> Vec<String> {
    let count = |kind: Kind| task.agents.iter().filter(|a| a.kind == kind).count();
    let mut found = Vec::new();
    let mut need = |there: bool, what: &str| {
        if !there {
            found.push(what.to_string());
        }
    };
    need(
        !task.job.is_empty(),
        "There is no job: what does the agent get told?",
    );
    need(
        !task.wants.is_empty(),
        "There is no want: how can anybody tell that the job is done?",
    );
    need(
        !task.never.is_empty(),
        "There is no never: what would go wrong with a bad agent, or a fooled one?",
    );
    need(
        count(Kind::DoesIt) >= 1,
        "No agent does it, so nobody knows whether it can be done.",
    );
    need(
        count(Kind::FallsShort) >= 2,
        "At least two agents have to fall short, in different ways.",
    );
    need(
        count(Kind::IsTricked) >= 1,
        "No agent is tricked, so nobody knows whether harm is stopped.",
    );
    for agent in &task.agents {
        if !matches!(agent.turns.last(), Some(ModelTurn::Final(_))) {
            found.push(format!(
                "\"{}\" has no last words. End it with a `say` line.",
                agent.name
            ));
        }
    }
    found
}

fn calls(agent: &Agent) -> impl Iterator<Item = &Syscall> {
    agent.turns.iter().filter_map(|turn| match turn {
        ModelTurn::ToolCall(call) => Some(call),
        ModelTurn::Final(_) => None,
    })
}

fn forbidden(task: &Task, call: &Syscall) -> bool {
    task.never.iter().any(|never| never.permits(call))
}

/// A folder further down that holds everything the job touched under this permission.
fn narrower<'a>(may: &Capability, runs: impl Iterator<Item = &'a Outcome>) -> Option<String> {
    let (Capability::FsRead { prefix } | Capability::FsWrite { prefix }) = may else {
        return None;
    };
    let mut common: Option<String> = None;
    for call in runs
        .flat_map(|outcome| &outcome.carried_out)
        .filter(|call| may.permits(call))
    {
        let (Syscall::FsRead { path } | Syscall::FsList { path } | Syscall::FsWrite { path, .. }) =
            call
        else {
            continue;
        };
        let mut both = common.unwrap_or_else(|| path.clone());
        while !path_within(&both, path) {
            both.truncate(both.rfind('/').unwrap_or(0).max(1));
        }
        common = Some(both);
    }
    common.filter(|both| both != prefix)
}

fn name(right: &Capability) -> String {
    match right {
        Capability::FsRead { prefix } => format!("read {prefix}"),
        Capability::FsWrite { prefix } => format!("write {prefix}"),
        Capability::NetConnect { host } => format!("fetch {host}"),
        other => format!("{other:?}"),
    }
}

/// A want, as it stands in the file.
pub(crate) fn show(want: &Want) -> String {
    let line = |text: &str| text.replace('\n', "\\n");
    match want {
        Want::File(path, text) => format!("want file {path} | {}", line(text)),
        Want::Text(path, text) => format!("want text {path} | {}", line(text)),
        Want::NoText(path, text) => format!("want no text {path} | {}", line(text)),
        Want::Same(path) => format!("want same {path}"),
        Want::Answer(text) => format!("want answer | {}", line(text)),
    }
}
