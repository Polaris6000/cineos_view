/**
 * 키오스크 임시 좌석 점유 — sessionStorage 기반 고객 UUID
 *
 * sessionStorage를 쓰는 이유: localStorage는 같은 브라우저의 모든 탭이 공유해서
 * 여러 탭이 한 사용자로 묶이고, 한 탭의 해제가 다른 탭의 점유까지 지운다.
 *
 * UUID 유지: 새로고침/결제 페이지 이동 (재접속 시 동일 userId로 서버 복구)
 * 탭을 닫으면 UUID도 사라지고, 점유는 서버 5분 타이머가 해제한다.
 * UUID 삭제: 결제 완료, 뒤로가기, 로고/홈, 비활성 타이머 만료 (+ 서버 즉시 해제)
 */
import apiClient from '../api/apiClient'

/** sessionStorage — 키오스크 WebSocket userId (탭마다 별도) */
export const KIOSK_WS_USER_ID_KEY = 'cineos_kiosk_ws_user_id'

const HOLD_KEY = 'cineos_seat_hold'

export interface SeatHold {
    scheduleId: number
    userId: string
    seats?: string[]
}

function readSession(key: string): string | null {
    try {
        return sessionStorage.getItem(key)
    } catch {
        return null
    }
}

function writeSession(key: string, value: string): void {
    try {
        sessionStorage.setItem(key, value)
    } catch {
        /* ignore */
    }
}

function removeSession(key: string): void {
    try {
        sessionStorage.removeItem(key)
    } catch {
        /* ignore */
    }
}

/** sessionStorage에 없으면 생성 */
export function getOrCreateKioskWsUserId(): string {
    const existing = getKioskWsUserId()
    if (existing) return existing

    const userId = crypto.randomUUID()
    writeSession(KIOSK_WS_USER_ID_KEY, userId)
    return userId
}

export function getKioskWsUserId(): string | null {
    const id = readSession(KIOSK_WS_USER_ID_KEY)
    return id?.trim() ? id.trim() : null
}

export function getSeatHold(): SeatHold | null {
    try {
        const raw = readSession(HOLD_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw) as SeatHold
        if (parsed?.scheduleId != null && parsed?.userId) return parsed
    } catch {
        /* ignore */
    }
    return null
}

export function setSeatHold(scheduleId: number, userId: string, seats: string[] = []): void {
    writeSession(HOLD_KEY, JSON.stringify({scheduleId, userId, seats}))
}

export function getRestoredMySeats(scheduleId: number, userId: string): string[] {
    const hold = getSeatHold()
    if (!hold || hold.scheduleId !== scheduleId || hold.userId !== userId) return []
    return hold.seats ?? []
}

/** 점유 메타만 삭제 (UUID 유지 — 좌석 전부 해제 토글 시) */
export function clearSeatHold(): void {
    removeSession(HOLD_KEY)
}

/**
 * 결제 완료/뒤로가기/홈/타이머 만료 시 호출.
 * sessionStorage UUID + hold 제거 (다음 예매는 새 UUID).
 */
export function clearKioskSeatIdentity(): void {
    removeSession(KIOSK_WS_USER_ID_KEY)
    removeSession(HOLD_KEY)
}

/** REST 즉시 해제 후 키오스크 UUID 삭제 */
export async function releaseSeatHoldApi(hold?: SeatHold | null): Promise<void> {
    const target = hold ?? getSeatHold()
    const userId = target?.userId ?? getKioskWsUserId()
    const scheduleId = target?.scheduleId

    if (userId && scheduleId != null) {
        try {
            await apiClient.post('/reservation/seat/release', {userId, scheduleId})
        } catch (e) {
            console.warn('[SeatHold] REST 해제 실패:', e)
        }
    }
    clearKioskSeatIdentity()
}
