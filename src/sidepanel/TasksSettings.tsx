// Settings > Tasks: Off Grid AI Desktop's Web Use and Computer Use settings (its Tasks tab),
// plus this browser's switch for running its web tasks here. The values are the desktop's,
// read and written over the paired link; the choices are shared/desktop/settings-options.ts.

import type { TaskOptions, TasksSettings as Tasks } from '@shared/bridge/settings'
import {
  desktopOptions,
  modelOptions,
  roleOptions,
  strategyOptions,
  UPDATE_DESKTOP
} from '@shared/desktop/settings-options'
import { BrowserTasksRow } from './BrowserTasksRow'
import { DesktopSection } from './DesktopSection'
import { useDesktopSettings } from './useDesktopSettings'
import { SectionLabel, Select } from './ui'
import { Group, Row, Toggle } from './alive-controls'

function TaskRows(props: {
  readonly name: string
  readonly value: TaskOptions & { readonly decisionModelId: string }
  readonly tasks: Tasks
  readonly onChange: (patch: Record<string, unknown>) => void
}) {
  const { name, value, onChange, tasks } = props
  const strategy = tasks.strategies?.find((option) => option.value === value.modelStrategy)
  return (
    <>
      <Row label="Model strategy">
        <Select
          label={`${name} model strategy`}
          value={value.modelStrategy}
          options={strategyOptions(tasks.strategies, value.modelStrategy)}
          onChange={(modelStrategy) => onChange({ modelStrategy })}
        />
      </Row>
      {Boolean(strategy?.decision.length) && (
        <Row label="Decision model">
          <Select
            label={`${name} decision model`}
            value={value.decisionModelId}
            options={roleOptions(strategy, { role: 'decision', current: value.decisionModelId })}
            onChange={(decisionModelId) => onChange({ decisionModelId })}
          />
        </Row>
      )}
      <Row label="Task context">
        <Select
          label={`${name} task context`}
          value={value.context}
          options={desktopOptions(tasks.options?.contexts, value.context)}
          onChange={(context) => onChange({ context })}
        />
      </Row>
      <Row label="Screenshot size">
        <Select
          label={`${name} screenshot size`}
          value={value.screenshotSize}
          options={desktopOptions(tasks.options?.screenshotSizes, value.screenshotSize)}
          onChange={(screenshotSize) => onChange({ screenshotSize })}
        />
      </Row>
      <Row label="Visual history">
        <Select
          label={`${name} visual history`}
          value={value.visualHistoryFrames}
          options={desktopOptions(tasks.options?.visualHistory, value.visualHistoryFrames)}
          onChange={(visualHistoryFrames) => onChange({ visualHistoryFrames })}
        />
      </Row>
      <Row label="Recovery checkpoint">
        <Select
          label={`${name} recovery checkpoint`}
          value={value.checkpointInterval}
          options={desktopOptions(tasks.options?.checkpoints, value.checkpointInterval)}
          onChange={(checkpointInterval) => onChange({ checkpointInterval })}
        />
      </Row>
    </>
  )
}

function RailToggles(props: {
  readonly rails: readonly string[]
  readonly options: readonly string[] | undefined
  readonly onChange: (rails: string[]) => void
}) {
  const flip = (rail: string, on: boolean) => {
    const next = on ? [...props.rails, rail] : props.rails.filter((r) => r !== rail)
    props.onChange([...new Set(next)])
  }
  return (
    <>
      {(props.options ?? props.rails).map((rail) => (
        <Row
          key={rail}
          label={rail}
          {...(props.options === undefined ? { hint: UPDATE_DESKTOP } : {})}
        >
          <Toggle
            label={`${rail} rail`}
            checked={props.rails.includes(rail)}
            disabled={props.options === undefined}
            onChange={(on) => flip(rail, on)}
          />
        </Row>
      ))}
    </>
  )
}

export function TasksSettings() {
  const settings = useDesktopSettings('tasks')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="task settings">
      {(tasks: Tasks) => (
        <>
          <Group index={0}>
            <BrowserTasksRow
              desktopWants={tasks.web.browserTarget === 'default_browser'}
              onUseHere={
                tasks.options?.browserTargets.includes('default_browser')
                  ? () => settings.change({ web: { browserTarget: 'default_browser' } })
                  : undefined
              }
            />
            <Row
              label="Grounding specialist"
              hint={
                tasks.groundingChoices.length
                  ? 'Web Use and Computer Use share this model'
                  : 'Install a Computer Use model in Models first'
              }
            >
              <Select
                label="Grounding specialist model"
                value={tasks.grounding}
                options={modelOptions(
                  tasks.strategies
                    ?.flatMap((strategy) => strategy.grounding)
                    .filter(
                      (choice, index, all) => all.findIndex((c) => c.id === choice.id) === index
                    ),
                  tasks.grounding
                )}
                onChange={(grounding) => settings.change({ grounding })}
              />
            </Row>
          </Group>
          <Group index={2}>
            <SectionLabel>Web Use</SectionLabel>
            <Row label="Browser" hint="Default browser runs web tasks in a tab of this browser">
              <Select
                label="Web Use browser"
                value={tasks.web.browserTarget}
                options={desktopOptions(tasks.options?.browserTargets, tasks.web.browserTarget)}
                onChange={(browserTarget) => settings.change({ web: { browserTarget } })}
              />
            </Row>
            <TaskRows
              name="Web Use"
              tasks={tasks}
              value={tasks.web}
              onChange={(web) => settings.change({ web })}
            />
          </Group>
          <Group index={3}>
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
              options={tasks.options?.rails}
              onChange={(enabledRails) => settings.change({ computer: { enabledRails } })}
            />
            <TaskRows
              name="Computer Use"
              tasks={tasks}
              value={tasks.computer}
              onChange={(computer) => settings.change({ computer })}
            />
          </Group>
        </>
      )}
    </DesktopSection>
  )
}
