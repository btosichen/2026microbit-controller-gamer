/**
 * 藍鷹出擊 —— micro:bit 無線遙控器（MakeCode JavaScript）
 * 適用：Yahboom 基礎遊戲手把（YB-EMH02，搖桿＋右手紅綠藍黃 4 顆按鍵）
 *
 * 使用前：
 *   1. 到 https://makecode.microbit.org 建立新專案
 *   2. 「擴充功能」搜尋 bluetooth，加入 Bluetooth（會提示移除 radio，請按同意）
 *   3. 齒輪 → 「專案設定」→ 勾選「No Pairing Required: Anyone can connect via Bluetooth.」→ 儲存
 *   4. 上方切到「JavaScript」，把本檔內容全部貼上取代，再按「下載」燒錄到 micro:bit
 *   5. 把 micro:bit 插上手把，打開手把電源開關
 *
 * 操作（不使用 micro:bit 的 A、B 鍵）：
 *   搖桿推動          → 移動戰機（往前推＝往上飛）
 *   紅色 B1、藍色 B3  → 射擊（按住連發）
 *   綠色 B2、黃色 B4  → 特殊攻擊：護盾衝擊波
 *   想改按鍵功能：修改下方 FIRE_PINS、SPECIAL_PINS 即可
 *
 * 手把腳位（Yahboom 基礎手把）：
 *   搖桿前後 P1（前 0、中 約 511、後 1023）  搖桿左右 P2（右 0、中 約 511、左 1023）
 *   搖桿按下 P8　紅 B1＝P13　綠 B2＝P14　藍 B3＝P15　黃 B4＝P16（按下＝0、放開＝1）
 *
 * 傳給瀏覽器（每 60 毫秒一行，格式與遊戲相同，遊戲不用改）：  x,y,a,b
 *   x：左右 -100～100（往右為正）   y：前後 -100～100（往前推為正＝往上飛）
 *   a：射擊鍵是否按著（1/0）        b：特殊攻擊鍵是否按著（1/0）
 *
 * 從瀏覽器收到（狀態改變時才送一個字母）：
 *   C 已連線   G 遊戲中   S 特殊攻擊冷卻中   H 受傷   P 暫停   O 遊戲結束
 */

// ====== 可修改的設定 ======
const FIRE_PINS = [DigitalPin.P13, DigitalPin.P15]      // 射擊：紅 B1、藍 B3
const SPECIAL_PINS = [DigitalPin.P14, DigitalPin.P16]   // 特殊攻擊：綠 B2、黃 B4
const STICK_PRESS_FIRES = true   // 按下搖桿也可以射擊；不想要就改成 false
const USE_TILT = false           // 改成 true＝改用 micro:bit 傾斜移動（不用搖桿）

let connected = false
let mode = "W"        // W＝等待連線
let hurtUntil = 0     // 受傷圖示顯示到什麼時候（毫秒）
let shown = ""        // 目前 LED 上的圖示，避免重複重畫
let centerFB = 511    // 搖桿前後中心值（開機時自動校正）
let centerLR = 511    // 搖桿左右中心值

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

// 按鍵設為上拉：放開＝1、按下＝0
for (let p of FIRE_PINS) {
    pins.setPull(p, PinPullMode.PullUp)
}
for (let p of SPECIAL_PINS) {
    pins.setPull(p, PinPullMode.PullUp)
}
pins.setPull(DigitalPin.P8, PinPullMode.PullUp)

// 開機時請不要碰搖桿：讀 10 次取平均當作中心點
function calibrateStick() {
    let sumFB = 0
    let sumLR = 0
    for (let i = 0; i < 10; i++) {
        sumFB += pins.analogReadPin(AnalogPin.P1)
        sumLR += pins.analogReadPin(AnalogPin.P2)
        basic.pause(10)
    }
    let fb = Math.idiv(sumFB, 10)
    let lr = Math.idiv(sumLR, 10)
    // 數值離 511 太遠，表示開機時搖桿被推著或沒插好手把，就用預設值
    centerFB = (fb > 350 && fb < 670) ? fb : 511
    centerLR = (lr > 350 && lr < 670) ? lr : 511
}

// 把搖桿讀值換成 -100～100：中心為 0，推到底為 ±100
function stickAxis(raw: number, center: number): number {
    let d = center - raw   // 前（或右）推時 raw 變小，所以用 center - raw 得到正值
    let range = d > 0 ? center : 1023 - center
    if (range < 50) {
        range = 50
    }
    return Math.constrain(Math.idiv(d * 100, range), -100, 100)
}

function anyPressed(list: DigitalPin[]): boolean {
    for (let p of list) {
        if (pins.digitalReadPin(p) == 0) {
            return true
        }
    }
    return false
}

calibrateStick()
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
        let x = 0
        let y = 0
        if (USE_TILT) {
            x = Math.constrain(Math.idiv(input.acceleration(Dimension.X), 10), -100, 100)
            y = Math.constrain(Math.idiv(input.acceleration(Dimension.Y), 10), -100, 100)
        } else {
            x = stickAxis(pins.analogReadPin(AnalogPin.P2), centerLR)   // 往右推＝正
            y = stickAxis(pins.analogReadPin(AnalogPin.P1), centerFB)   // 往前推＝正（往上飛）
        }
        let fire = anyPressed(FIRE_PINS) || (STICK_PRESS_FIRES && pins.digitalReadPin(DigitalPin.P8) == 0)
        let special = anyPressed(SPECIAL_PINS)
        bluetooth.uartWriteLine("" + x + "," + y + "," + (fire ? 1 : 0) + "," + (special ? 1 : 0))
    }
    basic.pause(60)
})

// 迴圈二：依照狀態更新 LED 圖示（只有狀態改變才重畫）
basic.forever(function () {
    let want = mode
    if (!connected) {
        want = "W"
    } else if (input.runningTime() < hurtUntil) {
        want = "H"
    }
    if (want != shown) {
        shown = want
        if (want == "W") {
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
