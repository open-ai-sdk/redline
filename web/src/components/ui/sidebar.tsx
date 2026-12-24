import { type JSX, splitProps } from 'solid-js'
import { cn } from '../../lib/utils'

export function Sidebar(props: JSX.HTMLAttributes<HTMLElement>) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <aside
      class={cn(
        'flex h-full w-[240px] flex-col border-r border-rule bg-[#0c0c0c] text-bone',
        local.class,
      )}
      {...others}
    />
  )
}

export function SidebarHeader(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <div
      class={cn('flex flex-col gap-3 border-b border-rule px-3.5 py-4', local.class)}
      {...others}
    />
  )
}

export function SidebarContent(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <div
      class={cn('flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-4', local.class)}
      {...others}
    />
  )
}

export function SidebarFooter(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <div
      class={cn('border-t border-rule px-3.5 py-3.5 bg-[#0a0a0a]', local.class)}
      {...others}
    />
  )
}

export function SidebarGroup(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, others] = splitProps(props, ['class'])
  return <div class={cn('flex flex-col gap-1', local.class)} {...others} />
}

export function SidebarGroupLabel(props: JSX.HTMLAttributes<HTMLDivElement>) {
  const [local, others] = splitProps(props, ['class'])
  return (
    <div
      class={cn(
        'px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3',
        local.class,
      )}
      {...others}
    />
  )
}

export function SidebarMenu(props: JSX.HTMLAttributes<HTMLUListElement>) {
  const [local, others] = splitProps(props, ['class'])
  return <ul class={cn('m-0 flex list-none flex-col gap-0.5 p-0', local.class)} {...others} />
}

export function SidebarMenuItem(props: JSX.HTMLAttributes<HTMLLIElement>) {
  const [local, others] = splitProps(props, ['class'])
  return <li class={cn('m-0 p-0', local.class)} {...others} />
}
