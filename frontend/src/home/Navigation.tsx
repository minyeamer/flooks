import { useContext, useRef, type ReactNode } from 'react'
import { AccountContext } from '../Profile'
import Modal from '../components/Modal'
import { labels } from './library'

const icons = {
  report: 'M5 2h10l5 5v15H5z M14 2v6h6 M9 12h7 M9 16h5',
  dashboard: 'M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z',
  chart: 'M4 3v17h17 M9 15v-4 M14 15V5 M19 15V8',
  dataset: 'M3 6c0-5 18-5 18 0s-18 5-18 0v12c0 5 18 5 18 0V6 M3 12c0 5 18 5 18 0',
  favorites: 'M12 2l3 6.5 7 1-5 5 1.2 7-6.2-3.4-6.2 3.4L7 14.5l-5-5 7-1Z',
  recent: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
}
export function Icon({ name, fill = false }: { name: keyof typeof icons; fill?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="19"
      height="19"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.7"
      fill={fill ? 'currentColor' : 'none'}
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={icons[name]} />
    </svg>
  )
}
export const tabs = { ...labels, favorites: '즐겨찾기', recent: '최근 항목' }
export type Tab = keyof typeof tabs

type Props = { tab?: Tab; count?: (t: Tab) => number }
export function Rail({ tab, count }: Props) {
  const account = useContext(AccountContext).enabled
  return (
    <div className="rail">
      <a href="/" className="wordmark">
        <i>F</i> flooks
      </a>
      {(Object.keys(tabs) as Tab[]).map((t) => (
        <a key={t} href={'?home=' + t} aria-current={tab === t ? 'page' : undefined}>
          <Icon name={t} />
          {tabs[t]}
          <small>{count?.(t)}</small>
        </a>
      ))}
      {account && <a href="?home=account">내 계정</a>}
      <a href="/api/docs" className="apiLink">
        REST API 문서 ↗
      </a>
    </div>
  )
}

export function Menu({
  title,
  children,
  action = false,
}: {
  title: string
  children: ReactNode
  action?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  return (
    <>
      <button
        className={action ? 'primary addMenu' : 'navToggle'}
        aria-label={title}
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        {action ? (
          '＋ 추가'
        ) : (
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          >
            <path d="M3 5h18M3 12h18M3 19h18" />
          </svg>
        )}
      </button>
      <Modal
        manual
        ref={ref}
        className={action ? 'actionSheet' : 'navigationSheet'}
        aria-label={title}
      >
        <div className="sheetHeading">
          <strong>{title}</strong>
          <button aria-label="닫기" onClick={() => ref.current?.close()}>
            ✕
          </button>
        </div>
        <div
          onClickCapture={(e) => {
            if (e.target instanceof Element && e.target.closest('button,a'))
              ref.current?.close()
          }}
        >
          {children}
        </div>
      </Modal>
    </>
  )
}
export function Navigation(props: Props) {
  return (
    <Menu title="탐색 메뉴">
      <Rail {...props} />
    </Menu>
  )
}
