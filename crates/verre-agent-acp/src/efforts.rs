//! Effort levels per model. An ACP session only tells the levels of the model it runs, so a preset
//! whose agent lists its models with their levels declares that command, and Verre runs it.

use std::{collections::BTreeMap, time::Duration};

use verre_agent_api::process::SpawnSpec;

use crate::quota::{run, NULL_DEVICE};

/// A native command that prints one model per line, and how to read its output.
#[derive(Clone, Copy)]
pub struct ModelsCommand {
    pub args: &'static [&'static str],
    pub parse: fn(&str) -> BTreeMap<String, Vec<String>>,
}

impl ModelsCommand {
    /// `agy models`. Every run would otherwise leave a log of its own in Antigravity's folder.
    pub const ANTIGRAVITY: Self = Self {
        args: &["--log-file", NULL_DEVICE, "models"],
        parse: antigravity_models,
    };
}

const TIMEOUT: Duration = Duration::from_secs(10);
/// The values of ACP's `thought_level` option, from low to max.
const LEVELS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

/// `None` when the command fails or prints no model.
pub(crate) async fn read(
    command: ModelsCommand,
    spec: &SpawnSpec,
) -> Option<BTreeMap<String, Vec<String>>> {
    let mut spec = spec.clone();
    spec.args = command.args.iter().map(Into::into).collect();
    #[cfg(windows)]
    spec.env
        .insert("AGY_CLI_DISABLE_AUTO_UPDATE".into(), "true".into());
    let output = run(spec, TIMEOUT).await?;
    output.contains('\t').then(|| (command.parse)(&output))
}

/// Reads lines such as `gemini-4-neon-xhigh<TAB>Gemini Neon (XHigh)`: a model with one of its
/// levels, or a model without levels as it is.
fn antigravity_models(output: &str) -> BTreeMap<String, Vec<String>> {
    let mut levels: BTreeMap<String, Vec<String>> = BTreeMap::new();
    let listed = output
        .lines()
        .filter_map(|line| line.split_once('\t'))
        .filter_map(|(id, _)| id.trim().rsplit_once('-'))
        .filter(|(model, level)| !model.is_empty() && LEVELS.contains(level));
    for (model, level) in listed {
        levels.entry(model.into()).or_default().push(level.into());
    }
    for levels in levels.values_mut() {
        levels.sort_by_key(|level| LEVELS.iter().position(|known| known == level));
        levels.dedup();
    }
    levels
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_levels_by_model_and_leaves_other_ids_alone() {
        let efforts = antigravity_models(
            "Fetching available models...\n\
             gemini-4-neon-high\tGemini Neon (High)\r\n\
             gemini-4-neon-xhigh\tGemini Neon (XHigh)\n\
             gemini-4-neon-low\tGemini Neon (Low)\n\
             gemini-4-neon-low\tGemini Neon (Low)\n\
             gemini-4-neon-max\tGemini Neon (Max)\n\
             claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)\n\
             gemini-pro-orchestrator-neon\tOrchestrator (Neon)\n\
             gemini-pro-orchestrator\tOrchestrator (Carbon)\n\
             some-model-ultrahigh\tSome Model (Ultrahigh)\n\
             another-model-highest\tAnother Model\n\
             high\tHigh\n\
             no-tab-high\n",
        );
        let expected = [
            ("claude-opus-5-5", vec!["medium"]),
            ("gemini-4-neon", vec!["low", "high", "xhigh", "max"]),
        ];
        assert_eq!(
            efforts,
            expected
                .into_iter()
                .map(|(model, levels)| (
                    model.to_owned(),
                    levels.into_iter().map(str::to_owned).collect()
                ))
                .collect()
        );
    }
}
