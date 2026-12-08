// 실패한 요청 (status로 401, 409 등을, code로 DUPLICATE_EMAIL 등을 구분할 수 있음)
// api.js와 mockApi.js가 함께 씀
export class ApiError extends Error {
  constructor(status, message, code) {
    super(message)
    this.status = status
    this.code = code
  }
}
