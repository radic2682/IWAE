import { lazy, Suspense, type ComponentType } from 'react'

/**
 * 처음 보일 때만 불러오는 조각. 이름 그대로 JSX 에 쓰면 된다(자리에서 조용히 기다린다).
 * 시작 묶음을 가볍게 하려고 대화창·설정 쪽처럼 열 때만 필요한 것에 쓴다.
 */
export function lazyBoundary<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const Loaded = lazy(async () => ({ default: await load() }))
  return function LazyBoundary(props: P) {
    return (
      <Suspense fallback={null}>
        <Loaded {...(props as P & Record<string, unknown>)} />
      </Suspense>
    )
  }
}
