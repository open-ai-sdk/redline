import * as DropdownMenuPrimitive from '@kobalte/core/dropdown-menu'
import { type ComponentProps, splitProps } from 'solid-js'
import { cn } from '../../lib/utils'

export const DropdownMenu = DropdownMenuPrimitive.Root
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger
export const DropdownMenuGroup = DropdownMenuPrimitive.Group

export function DropdownMenuContent(
  props: ComponentProps<typeof DropdownMenuPrimitive.Content>,
) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        class={cn(
          'z-50 min-w-[220px] overflow-hidden rounded-[2px] border border-rule-strong bg-carbon p-1 text-bone shadow-[0_12px_32px_rgba(0,0,0,0.72)] focus:outline-none',
          local.class,
        )}
        {...others}
      />
    </DropdownMenuPrimitive.Portal>
  )
}

export function DropdownMenuItem(
  props: ComponentProps<typeof DropdownMenuPrimitive.Item>,
) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <DropdownMenuPrimitive.Item
      class={cn(
        'relative flex cursor-pointer select-none items-center gap-2 rounded-[2px] px-2.5 py-2 text-xs outline-none transition-colors',
        'text-bone data-[highlighted]:bg-crimson-wash data-[highlighted]:text-bone data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        local.class,
      )}
      {...others}
    />
  )
}

export function DropdownMenuLabel(
  props: ComponentProps<typeof DropdownMenuPrimitive.GroupLabel>,
) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <DropdownMenuPrimitive.GroupLabel
      class={cn(
        'px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3',
        local.class,
      )}
      {...others}
    />
  )
}

export function DropdownMenuSeparator(
  props: ComponentProps<typeof DropdownMenuPrimitive.Separator>,
) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <DropdownMenuPrimitive.Separator
      class={cn('-mx-1 my-1 h-px bg-rule', local.class)}
      {...others}
    />
  )
}
