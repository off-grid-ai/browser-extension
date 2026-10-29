// Settings > Image, Settings > Transcription, and Settings > Voice:
// Off Grid AI Desktop's own values (its Image, Transcription and Voice tabs), read and changed
// over the paired link. Models themselves are picked in Models.

import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import type {
  ImageSettings as Image,
  TranscriptionSettings as Transcription,
  VoiceSettings as Voice
} from '@shared/bridge/settings'
import { IMAGE_SIZE_OPTIONS } from '@shared/desktop/settings-options'
import { listView } from '@shared/load-view'
import { DesktopSection } from './DesktopSection'
import { ControlSkeleton } from './alive-states'
import { useDesktopSettings } from './useDesktopSettings'
import { SectionLabel, Select } from './ui'
import { Group, Row, Slider, Toggle, useArrive } from './alive-controls'

const field =
  'w-full rounded-md border border-border-light bg-surface/60 px-2 py-1.5 text-h3 text-text backdrop-blur-sm transition-colors placeholder:text-text-disabled hover:border-text-disabled focus:border-primary focus:outline-none'

/** A text box that saves when it loses focus, so each keystroke is not a desktop write. */
function SavedText(props: {
  readonly label: string
  readonly value: string
  readonly placeholder?: string
  readonly multiline?: boolean
  readonly clean?: (raw: string) => string
  readonly onSave: (value: string) => void
}) {
  const [text, setText] = useState(props.value)
  useEffect(() => setText(props.value), [props.value])
  const common = {
    'aria-label': props.label,
    placeholder: props.placeholder,
    value: text,
    className: field,
    onBlur: () => text !== props.value && props.onSave(text)
  }
  return props.multiline ? (
    <textarea rows={3} {...common} onChange={(e) => setText(e.target.value)} />
  ) : (
    <input
      {...common}
      onChange={(e) => setText(props.clean ? props.clean(e.target.value) : e.target.value)}
    />
  )
}

export function ImageSettings() {
  const settings = useDesktopSettings('image')
  const arrive = useArrive()
  return (
    <DesktopSection value={settings.value} error={settings.error} what="image settings">
      {(image: Image) =>
        image.model === null ? (
          <motion.p {...arrive()} className="pt-3 text-meta text-text-muted">
            No image model in Off Grid AI Desktop yet. Download one in its Models screen.
          </motion.p>
        ) : (
          <>
            <Group index={0}>
              <Row label="Size">
                <Select
                  label="Image size"
                  value={image.size}
                  options={IMAGE_SIZE_OPTIONS}
                  onChange={(size) => settings.change({ size })}
                />
              </Row>
              <Slider
                label="Steps"
                value={image.steps}
                min={1}
                max={50}
                step={1}
                onChange={(steps) => settings.change({ steps })}
              />
              <Slider
                label="Guidance"
                value={image.cfgScale}
                min={0}
                max={20}
                step={0.5}
                onChange={(cfgScale) => settings.change({ cfgScale })}
              />
            </Group>
            <Group index={1}>
              <SectionLabel>Seed</SectionLabel>
              <SavedText
                label="Seed"
                placeholder="Random"
                value={image.seed}
                clean={(raw) => raw.replace(/\D/g, '').slice(0, 12)}
                onSave={(seed) => settings.change({ seed })}
              />
              <SectionLabel>Negative prompt</SectionLabel>
              <SavedText
                label="Negative prompt"
                placeholder="What to keep out of the image"
                value={image.negative}
                multiline
                onSave={(negative) => settings.change({ negative })}
              />
              <Row label="Enhance prompts" hint="Rewrite short prompts into detailed ones first">
                <Toggle
                  label="Enhance prompts"
                  checked={image.enhance}
                  onChange={(enhance) => settings.change({ enhance })}
                />
              </Row>
            </Group>
          </>
        )
      }
    </DesktopSection>
  )
}

export function TranscriptionSettings() {
  const settings = useDesktopSettings('transcription')
  return (
    <DesktopSection value={settings.value} error={settings.error} what="transcription settings">
      {(t: Transcription) => (
        <Group>
          <Row label="Spoken language" hint="What you speak into the mic">
            <Select
              label="Spoken language"
              value={t.language}
              options={t.languages.map((l) => ({ value: l.code, label: l.label }))}
              onChange={(language) => settings.change({ language })}
            />
          </Row>
        </Group>
      )}
    </DesktopSection>
  )
}

/** The desktop's own voice options. */
export function DesktopVoiceSettings(props: {
  /** The desktop's voices, or null while they are asked for. */
  readonly voices: readonly string[] | null
}) {
  const settings = useDesktopSettings('voice')
  const voices = listView(props.voices !== null, props.voices?.length ?? 0)
  return (
    <>
      <DesktopSection value={settings.value} error={settings.error} what="voice settings">
        {(voice: Voice) => (
          <Group>
            <Row label="Read aloud" hint="Answers can be read aloud">
              <Toggle
                label="Read aloud"
                checked={voice.ttsEnabled}
                onChange={(ttsEnabled) => settings.change({ ttsEnabled })}
              />
            </Row>
            {voices === 'loading' && (
              <Row label="Desktop voice">
                <ControlSkeleton label="Loading voices" />
              </Row>
            )}
            {voices === 'ready' && (
              <Row label="Desktop voice">
                <Select
                  label="Desktop voice"
                  value={voice.voice}
                  options={(props.voices ?? []).map((v) => ({ value: v, label: v }))}
                  onChange={(v) => settings.change({ voice: v })}
                />
              </Row>
            )}
            <Slider
              label="Playback speed"
              value={voice.speed}
              min={0.5}
              max={2}
              step={0.1}
              onChange={(speed) => settings.change({ speed })}
            />
          </Group>
        )}
      </DesktopSection>
    </>
  )
}
