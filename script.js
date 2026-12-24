let boardWidth = 5;
let boardHeight = 5;

let isMemoMode = false; // メモモードのON/OFF

let board = [];
let selectedCell = null;

const arrowMap = new Map();

class Cell {
    constructor(x, y) {
        this.x = x;
        this.y = y;
        this.neighbors = [];
        this.outgoing = new Set(); // 自分から出ている矢印 (基)
        this.incoming = new Set(); // 自分に入っている矢印 (先)
        this.baseValue = 1;        // 初期表示される数字
        this.targetValue = 0;      // ラテン方格上の正解値
        this.isFixed = false;      // 固定マス（四角）フラグ
        this.memos = new Set();
    }

    // 表示数値
    get value() {
        if (this.isFixed) return this.baseValue;
        return this.baseValue - this.outgoing.size + this.incoming.size;
    }
}

const boardElement = document.querySelector(".board-content");

const STORAGE_KEY = "number-connection_save";

// --------------------------------------------------
// ローカルストレージ関連処理
// --------------------------------------------------

// 状態の保存
function saveGameState() {
    const cellsData = [];
    const arrowsData = [];

    for (let y = 0; y < boardHeight; y++) {
        for (let x = 0; x < boardWidth; x++) {
            const cell = board[y][x];
            cellsData.push({
                x: cell.x,
                y: cell.y,
                baseValue: cell.baseValue,
                targetValue: cell.targetValue,
                isFixed: cell.isFixed,
                memos: Array.from(cell.memos)
            });

            // プレイヤーの矢印（outgoing）を保存
            for (const target of cell.outgoing) {
                arrowsData.push({
                    fromX: cell.x,
                    fromY: cell.y,
                    toX: target.x,
                    toY: target.y
                });
            }
        }
    }

    const gameState = {
        width: boardWidth,
        height: boardHeight,
        cells: cellsData,
        arrows: arrowsData
    };

    localStorage.setItem(STORAGE_KEY, JSON.stringify(gameState));
}

// 状態の削除（クリア時など）
function clearGameState() {
    localStorage.removeItem(STORAGE_KEY);
}

// 状態の読み込み・復元
function loadGameState() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return false;

    try {
        const data = JSON.parse(saved);
        boardWidth = data.width;
        boardHeight = data.height;

        // 盤面の基本枠組みを生成（Problem生成はスキップ）
        buildBoardDOM(boardWidth, boardHeight);

        // マス情報の復元
        data.cells.forEach(c => {
            const cell = board[c.y][c.x];
            cell.baseValue = c.baseValue;
            cell.targetValue = c.targetValue;
            cell.isFixed = c.isFixed;
            cell.memos = new Set(c.memos || []);
            updateCellMemoDisplay(cell);
        });

        // 矢印の復元
        data.arrows.forEach(a => {
            const from = board[a.fromY][a.fromX];
            const to = board[a.toY][a.toX];
            addArrow(from, to);
        });

        updateAllCellDisplay();
        buildMemoPalette(boardWidth);
        
        // 難易度ボタンの selected クラスを同期
        updateLevelButtonUI(boardWidth);

        return true;
    } catch (e) {
        console.error("セーブデータの読み込みに失敗しました:", e);
        clearGameState();
        return false;
    }
}

// プレイヤーの矢印が 1 本以上存在するか判定
function hasPlayerConnections() {
    return arrowMap.size > 0;
}

// --------------------------------------------------
// 盤面生成・UI初期化の分離
// --------------------------------------------------

// 盤面DOMとマスの初期構造のみを作る
function buildBoardDOM(width, height) {
    board = [];
    selectedCell = null;
    arrowMap.clear();
    boardElement.innerHTML = "";

    // SVGレイヤーと矢印マーカーの初期化
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("connection-layer");
    
    const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
    const marker = document.createElementNS("http://www.w3.org/2000/svg", "marker");
    marker.setAttribute("id", "arrowhead");
    marker.setAttribute("markerUnits", "userSpaceOnUse");
    marker.setAttribute("markerWidth", "20");
    marker.setAttribute("markerHeight", "20");
    marker.setAttribute("refX", "0");
    marker.setAttribute("refY", "10");
    marker.setAttribute("orient", "auto");
    
    const polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
    polygon.setAttribute("points", "0 0, 20 10, 0 20");
    polygon.setAttribute("fill", "#325aaf");

    marker.appendChild(polygon);
    defs.appendChild(marker);
    
    svg.appendChild(defs);
    boardElement.appendChild(svg);

    // ボード構築
    for (let y = 0; y < height; y++) {
        const row = document.createElement("div");
        row.classList.add("board-row");
        board[y] = [];

        for (let x = 0; x < width; x++) {
            const cell = new Cell(x, y);

            const wrapper = document.createElement("div");
            wrapper.classList.add("cell-wrapper");

            const button = document.createElement("button");
            board[y][x] = cell;
            button.classList.add("board-button");
            button.cell = cell;
            button.addEventListener("click", () => onCellClicked(cell));
            wrapper.appendChild(button);

            // 四隅のメモ表示用要素（tl:左上, tr:右上, bl:左下, br:右下）
            ["tl", "tr", "bl", "br"].forEach(pos => {
                const memoSpan = document.createElement("span");
                memoSpan.classList.add("cell-memo", pos);
                memoSpan.dataset.pos = pos;
                wrapper.appendChild(memoSpan);
            });

            row.appendChild(wrapper);
        }
        boardElement.appendChild(row);
    }

    setupNeighbors(width, height);

    const memoToolbar = document.querySelector(".memo-toolbar");
    if (memoToolbar) {
        memoToolbar.classList.remove("hidden");
    }

    buildMemoPalette(width);
    updateMemoPaletteUI(null);
}

// 完全な新規ゲームの作成（DOM作成 + パズル生成 + 保存）
function createBoard(width, height) {
    buildBoardDOM(width, height);
    generatePuzzle(width, height);
    updateAllCellDisplay();
    showClearPopup(false);
}

// 上下左右のみ隣接判定
function setupNeighbors(width, height) {
    const directions = [
        { dx: 0, dy: -1 }, { dx: 0, dy: 1 },
        { dx: -1, dy: 0 }, { dx: 1, dy: 0 }
    ];

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const cell = board[y][x];
            for (const dir of directions) {
                const nx = x + dir.dx;
                const ny = y + dir.dy;
                if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
                    cell.neighbors.push(board[ny][nx]);
                }
            }
        }
    }
}

// 問題自動生成
function generatePuzzle(width, height) {
    const solution = generateLatinSquare(width);
    
    const plannedOutgoing = Array.from({ length: height }, () => 
        Array.from({ length: width }, () => new Set())
    );

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            board[y][x].targetValue = solution[y][x];
            board[y][x].isFixed = false;
        }
    }

    // 固定マス（四角）候補を決定（孤立マスを作らない判定）
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const cell = board[y][x];
            
            // 一定確率でマスが固定マスになる
            if (Math.random() < 0.4) {
                let createsIsolatedCell = false;

                for (const neighbor of cell.neighbors) {
                    const fixedAroundNeighbor = neighbor.neighbors.filter(n => n.isFixed || n === cell).length;
                    
                    if (fixedAroundNeighbor === neighbor.neighbors.length) {
                        createsIsolatedCell = true;
                        break;
                    }
                }

                if (!createsIsolatedCell) {
                    cell.isFixed = true;
                }
            }
        }
    }

    // 可変マスリストの抽出
    const variableCells = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!board[y][x].isFixed) {
                variableCells.push(board[y][x]);
            }
        }
    }

    shuffle(variableCells);

    // すべての可変マスに最低1本の接続（出または入）を保証
    for (const cell of variableCells) {
        let activeConnections = plannedOutgoing[cell.y][cell.x].size;
        for (const neighbor of cell.neighbors) {
            if (plannedOutgoing[neighbor.y][neighbor.x].has(cell)) {
                activeConnections++;
            }
        }

        if (activeConnections === 0) {
            const validNeighbors = cell.neighbors.filter(n => !n.isFixed);
            if (validNeighbors.length > 0) {
                const target = validNeighbors[randomInt(0, validNeighbors.length - 1)];
                
                if (Math.random() < 0.5) {
                    plannedOutgoing[cell.y][cell.x].add(target);
                } else {
                    plannedOutgoing[target.y][target.x].add(cell);
                }
            }
        }
    }

    // 確率的に追加の矢印をランダム構築
    for (const cell of variableCells) {
        for (const neighbor of cell.neighbors) {
            if (neighbor.isFixed) continue;

            const hasOutgoing = plannedOutgoing[cell.y][cell.x].has(neighbor);
            const hasIncoming = plannedOutgoing[neighbor.y][neighbor.x].has(cell);

            if (!hasOutgoing && !hasIncoming && Math.random() < 0.25) {
                if (Math.random() < 0.5) {
                    plannedOutgoing[cell.y][cell.x].add(neighbor);
                } else {
                    plannedOutgoing[neighbor.y][neighbor.x].add(cell);
                }
            }
        }
    }

    // 各マスの初期値（baseValue）を決定
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const cell = board[y][x];

            if (cell.isFixed) {
                cell.baseValue = cell.targetValue;
            } else {
                const outCount = plannedOutgoing[y][x].size;
                let inCount = 0;
                
                for (const neighbor of cell.neighbors) {
                    if (plannedOutgoing[neighbor.y][neighbor.x].has(cell)) {
                        inCount++;
                    }
                }

                // 初期値 ＝ 目標値 ＋ 出ていく矢印数 － 入ってくる矢印数
                cell.baseValue = cell.targetValue + outCount - inCount;
            }
        }
    }

    // コンソールに正解の接続マップおよび目標のラテン方格を表示
    console.group("=== 正解データ（デバッグ情報） ===");
    
    // 正解のラテン方格をテーブル表示
    console.log("【完成形ラテン方格】");
    console.table(solution);

    // 正解の矢印接続リストを表示
    console.log("【正解の矢印リスト (基 -> 先)】");
    const solutionArrows = [];
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            for (const target of plannedOutgoing[y][x]) {
                solutionArrows.push({
                    "基 (From)": `(${x}, ${y}) [初期値: ${board[y][x].baseValue} -> 目標: ${board[y][x].targetValue}]`,
                    "先 (To)": `(${target.x}, ${target.y}) [初期値: ${target.baseValue} -> 目標: ${target.targetValue}]`
                });
            }
        }
    }
    
    if (solutionArrows.length > 0) {
        console.table(solutionArrows);
    } else {
        console.log("接続されている矢印はありません。");
    }

    console.groupEnd();
}

function generateLatinSquare(n) {
    let grid = [];
    for (let y = 0; y < n; y++) {
        grid[y] = [];
        for (let x = 0; x < n; x++) {
            grid[y][x] = ((x + y) % n) + 1;
        }
    }

    // 行（上下）のシャッフル
    for (let i = 0; i < n * 2; i++) {
        const r1 = randomInt(0, n - 1);
        const r2 = randomInt(0, n - 1);
        [grid[r1], grid[r2]] = [grid[r2], grid[r1]];
    }

    // 列（左右）のシャッフル
    for (let i = 0; i < n * 2; i++) {
        const c1 = randomInt(0, n - 1);
        const c2 = randomInt(0, n - 1);
        for (let y = 0; y < n; y++) {
            const temp = grid[y][c1];
            grid[y][c1] = grid[y][c2];
            grid[y][c2] = temp;
        }
    }

    // 数字そのもののシャッフル（1~N のラベルをシャッフル）
    const digits = Array.from({ length: n }, (_, i) => i + 1);
    shuffle(digits); // 1~nの配列をランダムにシャッフル

    // 数字の置き換え (1 -> digits[0], 2 -> digits[1], ...)
    for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
            grid[y][x] = digits[grid[y][x] - 1];
        }
    }

    return grid;
}

// プレイヤー操作・表示更新
function onCellClicked(cell) {
    // すでに選択中のマスを再クリック → 選択解除
    if (selectedCell === cell) {
        deselectCell();
        return;
    }

    // メモモードONのとき：固定マスも含めて選択を切り替える
    if (isMemoMode) {
        selectCell(cell);
        return;
    }

    // --- ここから通常モード（メモOFF） ---
    if (selectedCell === null) {
        selectCell(cell);
        return;
    }

    // ★ 隣接マス かつ 両方とも固定マスでないときだけ矢印を引いて解除
    if (selectedCell.neighbors.includes(cell) && !selectedCell.isFixed && !cell.isFixed) {
        tryToggleArrow(selectedCell, cell);
        deselectCell();
    } else {
        // それ以外（非隣接マス、または固定マス同士・固定マスを含む隣接）はそのマスを新たに選択
        selectCell(cell);
    }
}

function selectCell(cell) {
    if (selectedCell !== null) deselectCell();
    selectedCell = cell;
    getButton(cell).classList.add("selected");

    // ★ 同じ数字のマスをハイライト
    updateSameValueHighlight(cell);

    // メモモードがオフ かつ 選択マスが固定マスでないときだけ隣接マスをハイライト
    if (!isMemoMode && !cell.isFixed) {
        cell.neighbors.forEach(neighbor => {
            const btn = getButton(neighbor);
            if (btn && !neighbor.isFixed) {
                btn.classList.add("neighbor");
            }
        });
    }
    
    updateMemoPaletteUI(cell);
}

function deselectCell() {
    if (selectedCell !== null) {
        getButton(selectedCell).classList.remove("selected");
        for (const neighbor of selectedCell.neighbors) {
            getButton(neighbor).classList.remove("neighbor");
        }
    }
    selectedCell = null;
    updateSameValueHighlight(null);
    updateMemoPaletteUI(null);
}

function tryToggleArrow(from, to) {
    if (from.isFixed || to.isFixed) return;
    if (!from.neighbors.includes(to)) return;

    const hasSame = from.outgoing.has(to);
    const hasRev = from.incoming.has(to);

    if (hasSame) {
        removeArrow(from, to);
    } else {
        // 逆向きの矢印があれば消してから矢印を引く
        if (hasRev) removeArrow(to, from);
        addArrow(from, to);
    }

    updateAllCellDisplay();
    saveGameState();
    checkClear();
}

function addArrow(from, to) {
    from.outgoing.add(to);
    to.incoming.add(from);
    drawArrowLine(from, to);
}

function removeArrow(from, to) {
    from.outgoing.delete(to);
    to.incoming.delete(from);
    removeArrowLine(from, to);
}

function removeArrowLine(from, to) {
    const key = getArrowKey(from, to);
    const line = arrowMap.get(key);

    if (line) {
        line.remove();
        arrowMap.delete(key);
    }
}

function getArrowKey(from, to) {
    return `${from.x},${from.y}->${to.x},${to.y}`;
}

function getButtonCenter(button) {
    const buttonRect = button.getBoundingClientRect();
    const boardRect = boardElement.getBoundingClientRect();

    return {
        // boardElement に対するボタンの完全な中心座標（px）
        x: buttonRect.left - boardRect.left + buttonRect.width / 2,
        y: buttonRect.top - boardRect.top + buttonRect.height / 2
    };
}

// 2点間の中心座標から「マスの縁」の座標を計算する関数
function getEdgePoint(fromPos, toPos, radius) {
    const dx = toPos.x - fromPos.x;
    const dy = toPos.y - fromPos.y;
    const distance = Math.sqrt(dx * dx + dy * dy);

    if (distance === 0) return toPos;

    // 半径（マス中心から枠線まで）の分だけ手前で止める
    return {
        x: toPos.x - (dx / distance) * radius,
        y: toPos.y - (dy / distance) * radius
    };
}

function drawArrowLine(from, to) {
    const svg = boardElement.querySelector(".connection-layer");
    const buttonA = getButton(from);
    const buttonB = getButton(to);

    const posA = getButtonCenter(buttonA);
    const posB = getButtonCenter(buttonB);

    const radiusA = buttonA.offsetWidth / 2;
    const radiusB = buttonB.offsetWidth / 2;

    const arrowLength = 20;

    const startEdge = getEdgePoint(posB, posA, radiusA);
    const endEdge = getEdgePoint(posA, posB, radiusB + arrowLength);

    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", startEdge.x);
    line.setAttribute("y1", startEdge.y);
    line.setAttribute("x2", endEdge.x);
    line.setAttribute("y2", endEdge.y);
    line.classList.add("connection-line");

    const key = getArrowKey(from, to);

    line.setAttribute("marker-end", "url(#arrowhead)");
    arrowMap.set(key, line);

    svg.appendChild(line);
}

// セル表示および fixed クラスの更新
function updateAllCellDisplay() {
    for (let y = 0; y < boardHeight; y++) {
        for (let x = 0; x < boardWidth; x++) {
            const cell = board[y][x];
            const button = getButton(cell);
            
            // ボタンへのテキスト設定
            button.textContent = cell.value;

            if (cell.isFixed) {
                button.classList.add("fixed");
            } else {
                button.classList.remove("fixed");
            }
        }
    }
}

function updateSameValueHighlight(targetCell) {
    // まず既存の highlighted をすべて解除
    document.querySelectorAll(".board-button.highlighted").forEach(btn => {
        btn.classList.remove("highlighted");
    });

    if (!targetCell) return;

    const targetValue = targetCell.value;
    for (let y = 0; y < boardHeight; y++) {
        for (let x = 0; x < boardWidth; x++) {
            const c = board[y][x];
            if (c.value === targetValue) {
                const btn = getButton(c);
                if (btn) btn.classList.add("highlighted");
            }
        }
    }
}

// 指定したセルの四隅メモを更新する
function updateCellMemoDisplay(cell) {
    const button = getButton(cell);
    if (!button || !button.parentElement) return;
    const wrapper = button.parentElement;

    const tl = wrapper.querySelector(".cell-memo.tl");
    const tr = wrapper.querySelector(".cell-memo.tr");
    const bl = wrapper.querySelector(".cell-memo.bl");
    const br = wrapper.querySelector(".cell-memo.br");
    const slots = [tl, tr, bl, br];

    // 一旦リセット
    slots.forEach(el => {
        el.textContent = "";
        el.classList.remove("more");
    });

    if (cell.memos.size === 0) return;

    // 昇順にソート
    const sorted = Array.from(cell.memos).sort((a, b) => a - b);

    if (sorted.length <= 4) {
        // 1〜4個：すべてそのまま表示
        sorted.forEach((num, idx) => {
            slots[idx].textContent = num;
        });
    } else {
        // 5個以上：最初の3つを表示し、4つ目（右下）に残り件数を "+N" で表示
        slots[0].textContent = sorted[0];
        slots[1].textContent = sorted[1];
        slots[2].textContent = sorted[2];

        slots[3].textContent = "…"; // "…" にしたい場合はここを変更
        slots[3].classList.add("more");
    }
}

// パレットのボタンを生成（1〜盤面サイズ、最大20）
function buildMemoPalette(maxNum = 20) {
    const palette = document.querySelector(".memo-palette");
    if (!palette) return;
    palette.innerHTML = "";

    const count = Math.min(maxNum, 20);
    for (let n = 1; n <= count; n++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.classList.add("memo-num-btn");
        btn.dataset.num = String(n);
        btn.textContent = String(n);

        btn.addEventListener("click", () => {
            if (!selectedCell || selectedCell.isFixed) return;
            toggleCellMemo(selectedCell, n);
        });

        palette.appendChild(btn);
    }
}

// 選択マスのメモをON/OFF
function toggleCellMemo(cell, num) {
    if (cell.memos.has(num)) {
        cell.memos.delete(num);
    } else {
        cell.memos.add(num);
    }
    updateCellMemoDisplay(cell);
    updateMemoPaletteUI(cell);
    saveGameState();
}

// パレットのアクティブ色を選択マスのメモ状態に同期させる（位置は固定）
function updateMemoPaletteUI(cell) {
    const palette = document.querySelector(".memo-palette");
    if (!palette) return;

    // ★ メモモードON かつ 選択中 かつ 固定マスでないときだけパレットを表示
    const shouldShow = isMemoMode && Boolean(cell) && !cell.isFixed;
    palette.classList.toggle("hidden", !shouldShow);

    const buttons = palette.querySelectorAll(".memo-num-btn");
    buttons.forEach(btn => {
        const num = Number(btn.dataset.num);
        const isActive = Boolean(shouldShow && cell.memos.has(num));
        btn.classList.toggle("active", isActive);
    });
}

// メモモード切替ボタンの初期化
function setupMemoModeUI() {
    const memoBtn = document.querySelector(".memo-mode-button");
    const palette = document.querySelector(".memo-palette");
    if (!memoBtn || !palette) return;

    memoBtn.addEventListener("click", () => {
        isMemoMode = !isMemoMode;
        memoBtn.classList.toggle("active", isMemoMode);
        memoBtn.setAttribute("aria-pressed", String(isMemoMode));

        updateMemoPaletteUI(selectedCell);

        if (selectedCell) {
            // まず既存の隣接ハイライトを一度消す
            document.querySelectorAll(".neighbor").forEach(el => {
                el.classList.remove("neighbor");
            });

            // メモモードがOFFに戻った場合は再付与
            if (!isMemoMode) {
                selectedCell.neighbors.forEach(neighbor => {
                    const btn = getButton(neighbor);
                    if (btn && !neighbor.isFixed) {
                        btn.classList.add("neighbor");
                    }
                });
            }
        }
    });
}

// クリアチェック（ラテン方格成立 and 全ての可変マスに接続が存在）
function checkClear() {
    const N = boardWidth;

    // すべての可変マスに最低1本のプレイヤー接続があるか確認
    for (let y = 0; y < boardHeight; y++) {
        for (let x = 0; x < boardWidth; x++) {
            const cell = board[y][x];

            // 可変マスなのに矢印（出・入）が1本もない場合はクリア不可
            if (!cell.isFixed && cell.outgoing.size === 0 && cell.incoming.size === 0) {
                showClearPopup(false);
                return false;
            }
        }
    }

    // 行チェック
    for (let y = 0; y < N; y++) {
        const rowValues = new Set();
        for (let x = 0; x < N; x++) {
            const val = board[y][x].value;
            if (val < 1 || val > N || rowValues.has(val)) {
                showClearPopup(false);
                return false;
            }
            rowValues.add(val);
        }
    }

    // 列チェック
    for (let x = 0; x < N; x++) {
        const colValues = new Set();
        for (let y = 0; y < N; y++) {
            const val = board[y][x].value;
            if (val < 1 || val > N || colValues.has(val)) {
                showClearPopup(false);
                return false;
            }
            colValues.add(val);
        }
    }

    clearGameState();

    isMemoMode = false;
    const memoToolbar = document.querySelector(".memo-toolbar");
    if (memoToolbar) {
        memoToolbar.classList.add("hidden");
    }
    const memoBtn = document.querySelector(".memo-mode-button");
    if (memoBtn) {
        memoBtn.classList.remove("active");
        memoBtn.setAttribute("aria-pressed", "false");
    }

    updateMemoPaletteUI(null);

    showClearPopup(true);
    return true;
}

function showClearPopup(isClear) {
    const boardMask = document.querySelector(".board-mask");
    const popupContainer = document.querySelector(".clear-popup-container");

    if (isClear) {
        boardMask?.classList.add("show");
        popupContainer?.classList.add("show");
    } else {
        boardMask?.classList.remove("show");
        popupContainer?.classList.remove("show");
    }
}

function getButton(cell) {
    return boardElement
        .querySelectorAll(".board-row")[cell.y]
        .querySelectorAll(".board-button")[cell.x];
}

function getButtonCenter(button) {
    const buttonRect = button.getBoundingClientRect();
    const boardRect = boardElement.getBoundingClientRect();

    return {
        x: buttonRect.left - boardRect.left + buttonRect.width / 2,
        y: buttonRect.top - boardRect.top + buttonRect.height / 2
    };
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

function redrawLines() {
    const svg = boardElement.querySelector(".connection-layer");
    const defs = svg.querySelector("defs");
    
    svg.innerHTML = "";
    if (defs) svg.appendChild(defs);
    
    arrowMap.clear();

    for (let y = 0; y < boardHeight; y++) {
        for (let x = 0; x < boardWidth; x++) {
            const cell = board[y][x];
            
            for (const target of cell.outgoing) {
                drawArrowLine(cell, target, false);
            }
        }
    }
}

window.addEventListener("resize", redrawLines);

// 難易度（data-level）ごとの盤面サイズ定義
const LEVEL_SIZES = {
    easy: 5,    // 5x5
    normal: 10,  // 10x10
    hard: 15,     // 15x15
    extreme: 20      // 20x20
};

// 難易度ボタンの設定（確認ポップアップ付き）
function setupLevelButtons() {
    const levelButtons = document.querySelectorAll(".level-button");

    levelButtons.forEach(button => {
        button.addEventListener("click", (e) => {
            const targetButton = e.currentTarget;
            const level = targetButton.dataset.level;

            if (!LEVEL_SIZES[level]) return;
            const newSize = LEVEL_SIZES[level];

            // UI選択状態更新
            levelButtons.forEach(btn => btn.classList.remove("selected"));
            targetButton.classList.add("selected");

            boardWidth = newSize;
            boardHeight = newSize;

            clearGameState();

            // 新規盤面を作成（既存のセーブデータは上書き保存される）
            createBoard(boardWidth, boardHeight);
            buildMemoPalette(boardWidth);
            updateMemoPaletteUI(selectedCell);
        });
    });
}

function updateLevelButtonUI(size) {
    const levelButtons = document.querySelectorAll(".level-button");
    levelButtons.forEach(btn => {
        const level = btn.dataset.level;
        if (LEVEL_SIZES[level] === size) {
            btn.classList.add("selected");
        } else {
            btn.classList.remove("selected");
        }
    });
}

// --------------------------------------------------
// 初期起動処理
// --------------------------------------------------
setupLevelButtons();
setupMemoModeUI();
buildMemoPalette(boardWidth);

// 保存されたゲームがあれば復元、なければ新規作成
if (!loadGameState()) {
    createBoard(boardWidth, boardHeight);
}
