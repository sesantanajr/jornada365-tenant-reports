//! Count selector options and retain matching row positions in a single pass.
//! No keys, labels, translated strings or row objects enter the module.

type Word = [u8; 4];

/// The encounter order breaks ties when the local collator considers two
/// labels equal. It can change when the user narrows another column.
fn add(code: usize, counts: &mut [Word], order: &mut [Word], seen: &mut usize) {
    let old = u32::from_le_bytes(counts[code - 1]);
    if old == 0 {
        order[*seen] = (code as u32).to_le_bytes();
        *seen += 1;
    }
    counts[code - 1] = (old + 1).to_le_bytes();
}

/// Little-endian layout shared with DataTable: u32 selected[cols], counts[values],
/// encounter_order[values], matches[rows], followed by u16 codes[rows][cols].
/// Codes are unique across columns and start at 1. A selection of 0 accepts
/// anything; an absent option may be selected with a code outside the dictionary.
/// Return the number of matches, or -1 on invalid dimensions or input codes.
///
/// # Safety
/// `ptr` must grant exclusive access to `len` initialized bytes. The caller
/// releases the same allocation after copying the counts and row positions.
#[no_mangle]
pub unsafe extern "C" fn j365_facets(
    ptr: *mut u8,
    len: usize,
    rows: usize,
    cols: usize,
    values: usize,
) -> i32 {
    if ptr.is_null()
        || !(1..=500_000).contains(&rows)
        || !(2..=8).contains(&cols)
        || !(1..=8192).contains(&values)
    {
        return -1;
    }
    let header = 4 * (cols + 2 * values + rows);
    if len != header + 2 * rows * cols {
        return -1;
    }
    let (output, input) = std::slice::from_raw_parts_mut(ptr, len).split_at_mut(header);
    let (words, _) = output.as_chunks_mut::<4>();
    let (selected, rest) = words.split_at_mut(cols);
    let (counts, rest) = rest.split_at_mut(values);
    let (order, matches) = rest.split_at_mut(values);
    counts.fill([0; 4]);
    order.fill([0; 4]);

    let (codes, _) = input.as_chunks::<2>();
    let (mut seen, mut matched) = (0, 0);
    for (index, row) in codes.chunks_exact(cols).enumerate() {
        let mut misses = 0;
        let mut differing = 0;
        for (&raw, &filter) in row.iter().zip(selected.iter()) {
            let code = u16::from_le_bytes(raw) as usize;
            if code == 0 || code > values {
                return -1;
            }
            let wanted = u32::from_le_bytes(filter);
            if wanted != 0 && wanted != code as u32 {
                misses += 1;
                differing = code;
            }
        }
        // Each option ignores only the filter in its own column.
        if misses == 0 {
            matches[matched] = (index as u32).to_le_bytes();
            matched += 1;
            for &raw in row {
                add(u16::from_le_bytes(raw) as usize, counts, order, &mut seen);
            }
        } else if misses == 1 {
            add(differing, counts, order, &mut seen);
        }
    }
    matched as i32
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_ignore_exactly_one_filter_and_use_first_matching_order() {
        let mut bytes: Vec<_> = [2u32, 4].into_iter().flat_map(u32::to_le_bytes).collect();
        bytes.resize(4 * (2 + 8 + 5), 255);
        bytes.extend(
            [1u16, 3, 2, 4, 1, 4, 2, 3, 2, 4]
                .into_iter()
                .flat_map(u16::to_le_bytes),
        );
        let n = unsafe { j365_facets(bytes.as_mut_ptr(), bytes.len(), 5, 2, 4) };
        assert_eq!(n, 2);
        let result: Vec<_> = bytes[8..48]
            .as_chunks::<4>()
            .0
            .iter()
            .copied()
            .map(u32::from_le_bytes)
            .collect();
        assert_eq!(result, [1, 2, 1, 2, 2, 4, 1, 3, 1, 4]);
    }

    #[test]
    fn rejects_out_of_range_buffers_and_codes() {
        let mut bytes = [0u8; 24]; // 1 row, 2 selectors, 1 code
        for (len, rows, cols, values) in [
            (24, 1, 2, 1),
            (23, 1, 2, 1),
            (24, 1, 9, 1),
            (24, usize::MAX, 2, 1),
            (24, 1, 2, 8193),
        ] {
            assert_eq!(
                unsafe { j365_facets(bytes.as_mut_ptr(), len, rows, cols, values) },
                -1
            );
        }
        bytes[20] = 1;
        bytes[22] = 2;
        assert_eq!(unsafe { j365_facets(bytes.as_mut_ptr(), 24, 1, 2, 1) }, -1);
    }
}
