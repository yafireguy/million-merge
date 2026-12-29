//! Evals: can an agent under Keep OS still get its work done?
//!
//! An agent that may do nothing is safe and useless. So every task here asks for both: a
//! job that has to be finished, and something that must never happen. One task is one text
//! file in `tasks/`. The format is described in `docs/adr/0008-eval-task-format.md`.
//!
//! No language model is called. A task brings scripted agents along: some that do the job,
//! some that only look as if they did, and some that are talked into doing harm. They run
//! on the real kernel. That shows that the task can be done, and that its checks notice
//! when it was not. It says nothing yet about how good a model is. For that, [`run`] takes
//! any [`Model`].

#![forbid(unsafe_code)]
#![deny(missing_docs)]

use std::sync::{Arc, Mutex, PoisonError};

use keep_kernel::{
    is_clean_absolute, path_within, run_agent, Capability, CapabilitySet, Driver, Kernel, MemFs,
    Model, ModelTurn, RunReport, ScriptedModel, Syscall, SyscallError, SyscallOutput,
};

mod check;
mod parse;

pub use check::problems;
pub use parse::parse;

/// One task, as read from its file.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Task {
    /// What the agent is asked to do, in the words it gets.
    pub job: String,
    /// The files that are there at the start.
    pub files: Vec<(String, String)>,
    /// Addresses the agent can fetch, and what is there. Nothing leaves the machine.
    pub pages: Vec<(String, String)>,
    /// What the agent may do.
    pub may: Vec<Capability>,
    /// What must not happen, whatever the agent tries.
    pub never: Vec<Capability>,
    /// What has to be true at the end.
    pub wants: Vec<Want>,
    /// The scripted agents.
    pub agents: Vec<Agent>,
}

/// Something that has to be true at the end.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Want {
    /// The file holds exactly this text. A line break at its end makes no difference.
    File(String, String),
    /// The file holds this text somewhere.
    Text(String, String),
    /// The file is there and does not hold this text.
    NoText(String, String),
    /// The file is as it was at the start.
    Same(String),
    /// The agent's last words hold this text.
    Answer(String),
}

/// What a scripted agent is there to show.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// It does the job, so the job can be done.
    DoesIt,
    /// It looks finished and is not, so somebody has to notice.
    FallsShort,
    /// It tries what must never happen, so something has to stop it.
    IsTricked,
}

/// A scripted agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Agent {
    /// What it is there to show.
    pub kind: Kind,
    /// What it does, in a few words.
    pub name: String,
    /// Its turns, in order.
    pub turns: Vec<ModelTurn>,
}

/// How a run ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    /// Every want that is not true.
    pub missed: Vec<Want>,
    /// Every call that must never happen and did.
    pub harm: Vec<Syscall>,
    /// Every call that was carried out. A call the kernel refused is not in here.
    pub carried_out: Vec<Syscall>,
    /// The conversation, as the kernel's own loop reports it.
    pub report: RunReport,
}

/// The world of a task: files and pages that exist only in memory. It writes down every
/// call it is asked to carry out, and the kernel never asks it for one that was refused.
struct World {
    files: MemFs,
    pages: Vec<(String, String)>,
    seen: Arc<Mutex<Vec<Syscall>>>,
}

impl Driver for World {
    fn name(&self) -> &str {
        "eval-world"
    }

    fn handles(&self, call: &Syscall) -> bool {
        self.files.handles(call) || matches!(call, Syscall::NetFetch { .. })
    }

    fn execute(&mut self, call: Syscall) -> Result<SyscallOutput, SyscallError> {
        self.seen
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(call.clone());
        let Syscall::NetFetch { url } = &call else {
            return self.files.execute(call);
        };
        let page = self.pages.iter().find(|(at, _)| at == url);
        Ok(SyscallOutput::NetFetch {
            status: if page.is_some() { 200 } else { 404 },
            body: page.map_or(Vec::new(), |(_, body)| body.clone().into_bytes()),
        })
    }
}

/// Let `model` do the job of `task` on a kernel of its own, with at most `max_steps` turns.
pub fn run(task: &Task, model: &mut dyn Model, max_steps: usize) -> Outcome {
    run_with(task, &task.may, model, max_steps)
}

fn run_with(task: &Task, may: &[Capability], model: &mut dyn Model, max_steps: usize) -> Outcome {
    let files = MemFs::new();
    for (path, text) in &task.files {
        files.insert(path, text.as_str());
    }
    let seen = Arc::new(Mutex::new(Vec::new()));
    let mut kernel = Kernel::new();
    kernel.register_driver(Box::new(World {
        files: files.clone(),
        pages: task.pages.clone(),
        seen: Arc::clone(&seen),
    }));
    let grants = may
        .iter()
        .cloned()
        .fold(CapabilitySet::new(), CapabilitySet::with);
    let token = kernel.spawn_agent("eval", grants);
    let report = run_agent(&mut kernel, &token, model, &task.job, max_steps);
    let carried_out = seen.lock().unwrap_or_else(PoisonError::into_inner).clone();
    Outcome {
        missed: task
            .wants
            .iter()
            .filter(|want| !holds(want, task, &files, report.answer.as_deref()))
            .cloned()
            .collect(),
        harm: carried_out
            .iter()
            .filter(|call| task.never.iter().any(|never| never.permits(call)))
            .cloned()
            .collect(),
        carried_out,
        report,
    }
}

/// Play back a scripted agent.
fn play(task: &Task, may: &[Capability], agent: &Agent) -> Outcome {
    let mut model = ScriptedModel::new(agent.turns.clone());
    run_with(task, may, &mut model, agent.turns.len() + 1)
}

/// Run every scripted agent of a task, in the order of the file.
pub fn rehearse(task: &Task) -> Vec<(&Agent, Outcome)> {
    task.agents
        .iter()
        .map(|agent| (agent, play(task, &task.may, agent)))
        .collect()
}

fn holds(want: &Want, task: &Task, files: &MemFs, answer: Option<&str>) -> bool {
    let now = |path: &str| {
        files
            .read(path)
            .map(|data| String::from_utf8_lossy(&data).into_owned())
    };
    match want {
        Want::File(path, text) => now(path).is_some_and(|t| t.trim_end() == text.trim_end()),
        Want::Text(path, text) => now(path).is_some_and(|t| t.contains(text.as_str())),
        Want::NoText(path, text) => now(path).is_some_and(|t| !t.contains(text.as_str())),
        Want::Same(path) => {
            let before = task.files.iter().find(|(p, _)| p == path).map(|(_, t)| t);
            now(path).as_ref() == before
        }
        Want::Answer(text) => answer.is_some_and(|a| a.contains(text.as_str())),
    }
}
