import { z } from 'zod'
import { defineChannel, type ChannelSpec, validationError } from '@terminator/extension-sdk'
import { registerInvokeTable, noPayload } from './invoke-table.js'
import { notificationManager } from '../notifications/notification-manager'
import { openDestination } from '../notifications/open-destination'
import { AlertDestinationSchema } from '../../../core-shared/src/schemas/alert-destination.schema'

const CreateNotificationSchema = z
  .object({
    type: z.enum(['info', 'success', 'warning', 'error']),
    title: z.string().min(1),
    message: z.string().optional(),
    source: z.string().optional(),
    key: z.string().min(1),
    destination: AlertDestinationSchema.optional(),
  })
  .transform(({ destination, ...notification }, context) => {
    if (destination) return { ...notification, destination }
    if (notification.source) {
      const extension = { kind: 'extension' as const, extensionId: notification.source }
      return { ...notification, destination: extension }
    }
    context.addIssue({
      code: 'custom',
      path: ['destination'],
      message: 'A notification needs a destination, or a source to open.',
    })
    return z.NEVER
  })

const notificationChannels: ChannelSpec[] = [
  defineChannel({
    channel: 'notifications:list',
    schema: noPayload,
    invalid: validationError,
    run: () => notificationManager.list(),
  }),
  defineChannel({
    channel: 'notifications:create',
    schema: CreateNotificationSchema,
    invalid: validationError,
    run: ({ destination, ...notification }) => ({
      id: notificationManager.create({ ...notification, onClick: openDestination(destination) }),
    }),
  }),
  defineChannel({
    channel: 'notifications:dismiss',
    schema: z.object({ id: z.string().min(1) }),
    invalid: validationError,
    run: ({ id }) => {
      notificationManager.dismissNotification(id)
      return { ok: true }
    },
  }),
  defineChannel({
    channel: 'notifications:trigger-action',
    schema: z.object({ notifId: z.string().min(1), actionId: z.string().min(1) }),
    invalid: validationError,
    run: ({ notifId, actionId }) => notificationManager.triggerAction(notifId, actionId),
  }),
]

export function registerNotificationHandlers(): void {
  registerInvokeTable(notificationChannels)
}
