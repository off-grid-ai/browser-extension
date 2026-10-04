// Settings > Tasks: Off Grid AI Desktop's Web Use and Computer Use settings (its Tasks tab),
// plus this browser's switch for running its web tasks here. The values are the desktop's,
// read and written over the paired link; the choices are shared/desktop/settings-options.ts.

import type { ModelChoice, TaskOptions, TasksSettings as Tasks } from '@shared/bridge/settings'
import {
  BROWSER_OPTIONS,
  CHECKPOINT_OPTIONS,
  CONTEXT_OPTIONS,
  HISTORY_OPTIONS,
  SCREENSHOT_OPTIONS,
  STRATEGY_OPTIONS
} from '@shared/desktop/settings-options'
import { BrowserTasksRow } from './BrowserTasksRow'
import { DesktopSection } from './DesktopSection'
import { useDesktopSettings } from './useDesktopSettings'
import { Row, SectionLabel, Select, Toggle } from './ui'

const DECISION_STRATEGIES = new Set(['decision_plus_specialist', 'decision_plus_reasoning'])

function TaskRows(props: {
  readonly name: string
  readonly value: TaskOptions & { readonly decisionModelId: string }
  readonly decisionChoices: readonly ModelChoice[]
  readonly onChange: (patch: Record<string, unknown>) => void
}) {
  const { name, value, onChange } = props
  return (
    <>
      <Row label="Model strategy">
        <Select
          label={`${name} model strategy`}
          value={value.modelStrategy}
          options={STRATEGY_OPTIONS}
          onChange={(modelStrategy) => onChange({ modelStrategy })}
        />
      </Row>
      {DECISION_STRATEGIES.has(value.modelStrategy) && (
        <Row label="Decision model">
          <Select
            label={`${name} decision model`}
            value={value.decisionModelId}
            options={[
              { value: '', label: 'Default Decider model' },
              ...props.decisionChoices.map((c) => ({ value: c.id, label: c.label }))
            ]}
            onChange={(decisionModelId) => onChange({ decisionModelId })}
          />
        </Row>
      )}
      <Row label="Task context">
        <Select
          label={`${name} task context`}
          value={value.context}
          options={CONTEXT_OPTIONS}
          onChange={(context) => onChange({ context })}
        />
      </Row>
      <Row label="Screenshot size">
        <Select
          label={`${name} screenshot size`}
          value={value.screenshotSize}
          options={SCREENSHOT_OPTIONS}
          onChange={(screenshotSize) => onChange({ screenshotSize })}
        />
      </Row>
      <Row label="Visual history">
        <Select
          label={`${name} visual history`}
          value={value.visualHistoryFrames}
          options={HISTORY_OPTIONS}
          onChange={(visualHistoryFrames) => onChange({ visualHistoryFrames })}
        />
      </Row>
      <Row label="Recovery checkpoint">
        <Select
          label={`${name} recovery checkpoint`}
          value={value.checkpointInterval}
          options={CHECKPOINT_OPTIONS}
          onChange={(checkpointInterval) => onChange({ checkpointInterval })}
        />
      </Row>
    </>
  )
}

function RailToggles(props: {
  readonly rails: readonly string[]
  readonly onChange: (rails: string[]) => void
}) {
  const flip = (rail: string, on: boolean) => {
    const next = on ? [...props.rails, rail] : props.rails.filter((r) => r !== rail)
    if (next.length) {
      props.onChange([...new Set(next)])
    }
  }
  return (
    <>
      <Row label="Accessibility" hint="Reads the app's controls directly">
        <Toggle
          label="Accessibility rail"
          checked={props.rails.includes('ax')}
          onChange={(on) => flip('ax', on)}
        />
      </Row>
      <Row label="Vision" hint="Looks at the screen. One of the two stays on">
        <Toggle
          label="Vision rail"
          checked={props.rails.includes('vision')}
          onChange={(on) => flip('vision', on)}
        />
      </Row>
    </>
  )
}

export function TasksSettings() {
  const settings = useDesktopSettings('tasks')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="task settings">
      {(tasks: Tasks) => (
        <>
          <SectionLabel>This browser</SectionLabel>
          <BrowserTasksRow desktopWants={tasks.web.browserTarget === 'default_browser'} />
          <SectionLabel>Models</SectionLabel>
          <Row
            label="Grounding specialist"
            hint={
              tasks.groundingChoices.length
                ? 'Web Use and Computer Use share this model'
                : 'Install a Computer Use model in Models first'
            }
          >
            {tasks.groundingChoices.length > 0 && (
              <Select
                label="Grounding specialist model"
                value={tasks.grounding}
                options={[
                  ...(tasks.grounding ? [] : [{ value: '', label: 'Choose model' }]),
                  ...tasks.groundingChoices.map((c) => ({ value: c.id, label: c.label }))
                ]}
                onChange={(grounding) => grounding && settings.change({ grounding })}
              />
            )}
          </Row>
          <SectionLabel>Web Use</SectionLabel>
          <Row label="Browser" hint="Default browser runs web tasks in a tab of this browser">
            <Select
              label="Web Use browser"
              value={tasks.web.browserTarget}
              options={BROWSER_OPTIONS}
              onChange={(browserTarget) => settings.change({ web: { browserTarget } })}
            />
          </Row>
          <TaskRows
            name="Web Use"
            decisionChoices={tasks.decisionChoices}
            value={tasks.web}
            onChange={(web) => settings.change({ web })}
          />
          <SectionLabel>Computer Use</SectionLabel>
          <Row label="Picture in Picture">
            <Toggle
              label="Picture in Picture"
              checked={tasks.computer.showPictureInPicture}
              onChange={(showPictureInPicture) =>
                settings.change({ computer: { showPictureInPicture } })
              }
            />
          </Row>
          <RailToggles
            rails={tasks.computer.enabledRails}
            onChange={(enabledRails) => settings.change({ computer: { enabledRails } })}
          />
          <TaskRows
            name="Computer Use"
            decisionChoices={tasks.decisionChoices}
            value={tasks.computer}
            onChange={(computer) => settings.change({ computer })}
          />
        </>
      )}
    </DesktopSection>
  )
}
