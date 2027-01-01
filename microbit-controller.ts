/**
 * 藍鷹出擊 —— micro:bit 無線遙控器（Yahboom YB-EMH02 搖桿手把版，MakeCode JavaScript）
 *
 * 手把腳位（YB-EMH02 v1.2）
 *   左手搖桿：X 軸 P2、Y 軸 P1（類比）；搖桿按下 P8
 *   右手四鍵：B1 紅 P13、B2 綠 P14、B3 藍 P15、B4 黃 P16
 *   （不使用 micro:bit 本身的 A、B 鍵）
 *
 * 預設按鍵功能（可在下方 FIRE_PINS／SPECIAL_PINS 修改）
 *   射擊（按住連發）：紅 P13、藍 P15
 *   特殊攻擊　　　　：綠 P14、黃 P16、按下搖桿 P8
 *
 * 使用前：
 *   1. 到 https://makecode.microbit.org 建立新專案
 *   2. 「擴充功能」搜尋 bluetooth，加入 Bluetooth（會提示移除 radio，請按同意）
 *   3. 齒輪 → 「專案設定」→ 勾選「No Pairing Required: Anyone can connect via Bluetooth.」→ 儲存
 *   4. 上方切到「JavaScript」，把本檔內容全部貼上取代，再按「下載」燒錄到 micro:bit
 *   5. 把 micro:bit 插上手把、打開手把電源。開機的 1 秒內「不要碰搖桿和按鍵」，程式會自動校正中心點
 *
 * 按鍵測試：還沒連線時，按下按鍵，LED 會顯示 1～4（紅、綠、藍、黃）或 Z（搖桿按下），方便確認腳位
 *
 * 傳給瀏覽器（每 60 毫秒一行，格式和遊戲相同，遊戲不用改）： x,y,a,b
 *   x：搖桿左右 -100～100（往右為正）
 *   y：搖桿上下 -100～100（往上為正）
 *   a：射擊鍵是否按著（1／0）　b：特殊攻擊鍵是否按著（1／0）
 *
 * 從瀏覽器收到（狀態改變時才送一個字母）：
 *   C 已連線   G 遊戲中   S 特殊攻擊冷卻中   H 受傷   P 暫停   O 遊戲結束
 */

// ====== 可修改的設定 ======
const PIN_X = AnalogPin.P2            // 搖桿左右
const PIN_Y = AnalogPin.P1            // 搖桿上下
const FIRE_PINS = [DigitalPin.P13, DigitalPin.P15]                       // 射擊鍵
const SPECIAL_PINS = [DigitalPin.P14, DigitalPin.P16, DigitalPin.P8]     // 特殊攻擊鍵
const INVERT_X = false                // 左右相反時改成 true（也可以在遊戲設定面板勾「方向反轉」）
const INVERT_Y = false                // 上下相反時改成 true
const DEADZONE = 30                   // 搖桿中心的死區（0～1023 的原始值），手放開飛機還會飄就調大
const FULL = 420                      // 推到距離中心多少（原始值）算「推到底」

let connected = false
let mode = "W"        // W＝等待連線
let hurtUntil = 0     // 受傷圖示顯示到什麼時候（毫秒）
let shown = ""        // 目前 LED 上的圖示，避免重複重畫
let centerX = 512
let centerY = 512
const ALL_PINS = [DigitalPin.P13, DigitalPin.P14, DigitalPin.P15, DigitalPin.P16, DigitalPin.P8]
const PIN_LABEL = ["1", "2", "3", "4", "Z"]
let idle: number[] = []   // 每個按鍵「沒按」時讀到的值（自動判斷按下是 0 還是 1）

// 自訂圖示
const ICON_WAIT = images.createImage(`
    . # # . .
    . # . # .
    . # # . .
    . # . # .
    . # # . .
    `)
const ICON_PLANE = images.createImage(`
    . . # . .
    . # # # .
    # # # # #
    . . # . .
    . # # # .
    `)
const ICON_COOL = images.createImage(`
    . . # . .
    . # . # .
    # . . . #
    . # . # .
    . . # . .
    `)

// ====== 開機校正：記下搖桿中心點與按鍵放開時的狀態 ======
for (let k = 0; k < ALL_PINS.length; k++) {
    pins.setPull(ALL_PINS[k], PinPullMode.PullUp)
}
basic.pause(200)
let sumX = 0
let sumY = 0
for (let i = 0; i < 16; i++) {
    sumX += pins.analogReadPin(PIN_X)
    sumY += pins.analogReadPin(PIN_Y)
    basic.pause(20)
}
centerX = Math.idiv(sumX, 16)
centerY = Math.idiv(sumY, 16)
for (let k = 0; k < ALL_PINS.length; k++) {
    idle.push(pins.digitalReadPin(ALL_PINS[k]))
}

function isDown(p: DigitalPin): boolean {
    let k = ALL_PINS.indexOf(p)
    let rest = k >= 0 ? idle[k] : 1
    return pins.digitalReadPin(p) != rest
}
function anyDown(list: DigitalPin[]): number {
    for (let k = 0; k < list.length; k++) {
        if (isDown(list[k])) {
            return 1
        }
    }
    return 0
}
// 把搖桿原始值換成 -100～100：扣掉中心點、套用死區、推到底約等於 55
//（遊戲預設「推到 55 就是最高速」，所以靈敏度維持遊戲預設即可）
function axis(raw: number, center: number, invert: boolean): number {
    let d = center - raw          // 依 YB-EMH02：數值變小＝往右／往上
    if (invert) {
        d = -d
    }
    if (Math.abs(d) <= DEADZONE) {
        return 0
    }
    let sign = d > 0 ? 1 : -1
    let v = Math.idiv((Math.abs(d) - DEADZONE) * 60, FULL - DEADZONE)
    return Math.constrain(sign * v, -100, 100)
}

bluetooth.startUartService()

bluetooth.onBluetoothConnected(function () {
    connected = true
    mode = "C"
})

bluetooth.onBluetoothDisconnected(function () {
    connected = false
    mode = "W"
})

// 收到遊戲送來的狀態指令
bluetooth.onUartDataReceived(serial.delimiters(Delimiters.NewLine), function () {
    let line = bluetooth.uartReadUntil(serial.delimiters(Delimiters.NewLine))
    if (line.length == 0) {
        return
    }
    let cmd = line.charAt(0)
    if (cmd == "H") {
        hurtUntil = input.runningTime() + 600
    } else if (cmd == "C" || cmd == "G" || cmd == "S" || cmd == "P" || cmd == "O") {
        mode = cmd
    }
    // 其他看不懂的資料直接忽略
})

// 迴圈一：送出搖桿與按鍵（每秒約 16 次，資料很小，不會塞住藍牙）
basic.forever(function () {
    if (connected) {
        let x = axis(pins.analogReadPin(PIN_X), centerX, INVERT_X)
        let y = axis(pins.analogReadPin(PIN_Y), centerY, INVERT_Y)
        let a = anyDown(FIRE_PINS)
        let b = anyDown(SPECIAL_PINS)
        bluetooth.uartWriteLine("" + x + "," + y + "," + a + "," + b)
    }
    basic.pause(60)
})

// 迴圈二：依照狀態更新 LED 圖示（只有狀態改變才重畫）
basic.forever(function () {
    let want = mode
    if (!connected) {
        want = "W"
        // 按鍵測試：還沒連線時，按下哪個鍵就顯示它的編號
        for (let k = 0; k < ALL_PINS.length; k++) {
            if (pins.digitalReadPin(ALL_PINS[k]) != idle[k]) {
                want = "K" + PIN_LABEL[k]
            }
        }
    } else if (input.runningTime() < hurtUntil) {
        want = "H"
    }
    if (want != shown) {
        shown = want
        if (want.charAt(0) == "K") {
            basic.showString(want.charAt(1), 0)  // 按鍵測試：1 紅、2 綠、3 藍、4 黃、Z 搖桿
        } else if (want == "W") {
            ICON_WAIT.showImage(0, 0)          // B：等待藍牙連線
        } else if (want == "C") {
            basic.showIcon(IconNames.Yes, 0)   // 勾勾：已連線
        } else if (want == "G") {
            ICON_PLANE.showImage(0, 0)         // 飛機：遊戲中（特殊攻擊可用）
        } else if (want == "S") {
            ICON_COOL.showImage(0, 0)          // 空心菱形：特殊攻擊冷卻中
        } else if (want == "H") {
            basic.showIcon(IconNames.Sad, 0)   // 哭臉：受傷
        } else if (want == "P") {
            basic.showIcon(IconNames.Asleep, 0) // 睡覺：暫停
        } else if (want == "O") {
            basic.showIcon(IconNames.Skull, 0)  // 骷髏：遊戲結束
        }
    }
    basic.pause(50)
})
