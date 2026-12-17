import React from 'react'
import { HOME_MEASURES, plural } from '@terminator/extension-sdk/plain'
import { measureReading, type InsightsWindow } from '../../home/insights'
import type { AttentionMeasures } from '../../../../core-shared/src/home/attention-measures'
import type { HomeMeasure } from '../../../../core-shared/src/schemas/home-feed.schema'

interface InsightsHeadlineProps {
  attention: AttentionMeasures | null
  measures: readonly HomeMeasure[]
  chosen: InsightsWindow
}

function waitSentence(attention: AttentionMeasures | null): string {
  if (attention === null || attention.waitsOnYou.count === 0) return 'No agent waited on you.'
  const minutes = Math.round(attention.waitsOnYou.medianMinutes)
  return `Agents waited on you for ${minutes} ${plural(minutes, 'minute')} at the median.`
}

/** The window's status in one sentence: the median wait on you, then what merged when measured. */
export function InsightsHeadline(props: InsightsHeadlineProps): React.JSX.Element {
  const shipped = measureReading(props.measures, HOME_MEASURES.shipped, props.chosen)
  const merged =
    shipped === null ? '' : ` ${shipped.value} ${plural(shipped.value, 'pull request')} merged.`
  return <h1 className="ins__headline">{`${waitSentence(props.attention)}${merged}`}</h1>
}
