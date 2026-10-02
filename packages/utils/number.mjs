/**
 * 两个闭区间是否有交集。`null` / `undefined` 代表该侧不设限。
 *
 * **NaN 一律视为调用方的错误并抛出**，不静默返回 false。
 * 这条是有来历的：薪资筛选曾把用户留空的边界经 `parseFloat(null)` 变成 NaN 传进来，
 * 而 `任何数 <= NaN` 恒为 false——于是「有一侧没填」被悄悄翻译成「所有岗位都不匹配」，
 * 从外面看就是「一个也投不出去」，没有任何线索指向这里。
 * 宁可当场报错，也不要让一个不可能有答案的输入伪装成一个确定的答案。
 */
export function hasIntersection(interval1, interval2) {
    const normalizeInterval = (interval, which) => {
        const [start, end] = interval;
        const norm = (v, side) => {
            if ([null, undefined].includes(v)) {
                return side === 'start' ? -Infinity : Infinity;
            }
            const n = typeof v === 'number' ? v : Number(v);
            if (Number.isNaN(n)) {
                throw new TypeError(
                    `hasIntersection: 第 ${which} 个区间的${side === 'start' ? '下界' : '上界'}是 NaN。` +
                    '不设限请传 null/undefined——NaN 会让比较恒为 false，等于悄悄拦下全部。'
                );
            }
            return n;
        };
        return [norm(start, 'start'), norm(end, 'end')];
    };

    const [norm1Start, norm1End] = normalizeInterval(interval1, 1);
    const [norm2Start, norm2End] = normalizeInterval(interval2, 2);

    return Math.max(norm1Start, norm2Start) <= Math.min(norm1End, norm2End);
}
