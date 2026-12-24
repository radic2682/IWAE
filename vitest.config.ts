import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    // 순수 TS 테스트는 가벼운 node 환경에서 돈다. React 를 실제로
    // 렌더해야 하는 .tsx 테스트만 파일 첫 줄 주석으로 jsdom 을 쓴다.
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'setup/ui/**/*.test.ts'],
    setupFiles: ['src/ui/test-setup.ts'],
    // 화면을 기다리는 시간(test-setup 의 6초)보다 길어야 무엇을 못 찾았는지가 남는다
    testTimeout: 20_000,
  },
})
