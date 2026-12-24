/**
 * 앱 화면(main thread)이 부르는 OpenCV 자리. OCR 은 worker 에서만 돌고 worker 파일에 OpenCV 가 따로 들어 있다.
 * 진짜 묶음은 불러오는 순간 글자로 만든 코드를 실행(eval)하는데 배포판 CSP 가 막아, OCR 부품 전체를 불러오지 못한다.
 */
export default {}
