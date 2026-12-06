import type {
  AgentQuestionChoice,
  AgentQuestionField,
} from '../../../../core-shared/src/types/index.js'

interface PropertySchema {
  type?: unknown
  title?: unknown
  description?: unknown
  oneOf?: unknown
  items?: { anyOf?: unknown }
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null)

/** The titled options of a choice, or null when they are not all titled options. */
function choicesOf(options: unknown): AgentQuestionChoice[] | null {
  if (!Array.isArray(options)) return null
  const choices = options.map((option: Record<string, unknown>) => ({
    value: option?.const,
    title: option?.title,
    description: textOrNull(option?.description),
  }))
  const titled = choices.every(
    (choice) => typeof choice.value === 'string' && typeof choice.title === 'string'
  )
  return titled ? (choices as AgentQuestionChoice[]) : null
}

/** The field a property shows as, or null for one the agent tab cannot show. */
function fieldOf(key: string, property: PropertySchema): AgentQuestionField | null {
  const shown = {
    key,
    title: textOrNull(property.title),
    description: textOrNull(property.description),
  }
  if (property.type === 'array') {
    const choices = choicesOf(property.items?.anyOf)
    return choices && { ...shown, input: 'many', choices }
  }
  if (property.type !== 'string') return null
  if (property.oneOf === undefined) return { ...shown, input: 'text', choices: [] }
  const choices = choicesOf(property.oneOf)
  return choices && { ...shown, input: 'one', choices }
}

/** The fields of a form's `requestedSchema`, or null when any of them cannot be shown. It comes
 * from the agent, so only the shapes Claude's questions use are read: a titled pick of one
 * (`oneOf`), of several (`items.anyOf`), and free text. */
export function questionFieldsOf(schema: unknown): AgentQuestionField[] | null {
  const properties = (schema as { properties?: unknown } | null)?.properties
  if (!properties || typeof properties !== 'object') return null
  const fields = Object.entries(properties as Record<string, PropertySchema>).map(
    ([key, property]) => fieldOf(key, property ?? {})
  )
  return fields.length > 0 && fields.every((field) => field !== null)
    ? (fields as AgentQuestionField[])
    : null
}
