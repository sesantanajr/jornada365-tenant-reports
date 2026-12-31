//! Categorical columns. The browser assigns codes and resolves locale ties.
//! Only integers cross the boundary. A zero code represents a missing value.

const MAX_ROWS: usize = 500_000;
const MAX_RANKS: usize = 8_192;

/// Stable counting sort in O(rows + ranks). Replace little-endian u32 codes
/// with zero-based row positions. Missing values follow all other groups.
/// Return 1 on success or 0 without modifying a rejected buffer.
///
/// # Safety
/// `ptr` must grant exclusive access to `bytes` initialized bytes for the
/// duration of the call. The caller releases the allocation with j365_free.
#[no_mangle]
pub unsafe extern "C" fn j365_order_ranks(
    ptr: *mut u8,
    bytes: usize,
    rows: usize,
    ranks: usize,
    descending: bool,
) -> i32 {
    if ptr.is_null()
        || !(5_000..=MAX_ROWS).contains(&rows)
        || !(1..=MAX_RANKS).contains(&ranks)
        || bytes != rows * 4
    {
        return 0;
    }
    let (words, _) = std::slice::from_raw_parts_mut(ptr, bytes).as_chunks_mut::<4>();
    // Preserve the validated input in two bytes per row while writing u32
    // positions back to the caller. Codes need not be contiguous in a subset.
    let mut codes = Vec::with_capacity(rows);
    let mut offsets = vec![0usize; ranks + 1];
    for &word in words.iter() {
        let code = u32::from_le_bytes(word) as usize;
        if code > ranks {
            return 0;
        }
        offsets[code] += 1;
        codes.push(code as u16);
    }

    // Reverse the order of groups only. Visit rows in their original order
    // in both directions, including all rows in the final missing-value group.
    let mut next = 0;
    for i in 0..ranks {
        let code = if descending { ranks - i } else { i + 1 };
        let size = offsets[code];
        offsets[code] = next;
        next += size;
    }
    offsets[0] = next;
    for (row, code) in codes.into_iter().enumerate() {
        let cursor = &mut offsets[code as usize];
        words[*cursor] = (row as u32).to_le_bytes();
        *cursor += 1;
    }
    1
}

/// Little-endian u32 layout: codes[rows], counts[ranks+1], first_row[ranks+1].
/// Count missing values in slot 0. First positions are zero-based within the
/// filtered input. An absent category has count 0 and first position u32::MAX.
/// Return 1 on success or 0 without modifying a rejected buffer.
///
/// # Safety
/// `ptr` must grant exclusive access to `bytes` initialized bytes for the
/// duration of the call. The caller releases the allocation with j365_free.
#[no_mangle]
pub unsafe extern "C" fn j365_distribution(
    ptr: *mut u8,
    bytes: usize,
    rows: usize,
    ranks: usize,
) -> i32 {
    if ptr.is_null()
        || !(1..=MAX_ROWS).contains(&rows)
        || !(1..=MAX_RANKS).contains(&ranks)
        || bytes != (rows + 2 * (ranks + 1)) * 4
    {
        return 0;
    }
    let (words, _) = std::slice::from_raw_parts_mut(ptr, bytes).as_chunks_mut::<4>();
    let (codes, output) = words.split_at_mut(rows);
    let mut groups = vec![(0u32, u32::MAX); ranks + 1];
    for (row, &word) in codes.iter().enumerate() {
        let Some((count, first)) = groups.get_mut(u32::from_le_bytes(word) as usize) else {
            return 0;
        };
        if *count == 0 {
            *first = row as u32;
        }
        *count += 1;
    }
    let (counts, first_rows) = output.split_at_mut(ranks + 1);
    for (code, (count, first)) in groups.into_iter().enumerate() {
        counts[code] = count.to_le_bytes();
        first_rows[code] = first.to_le_bytes();
    }
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pack(values: &[u32]) -> Vec<u8> {
        values.iter().flat_map(|x| x.to_le_bytes()).collect()
    }

    fn unpack(bytes: &[u8]) -> Vec<u32> {
        bytes
            .as_chunks::<4>()
            .0
            .iter()
            .copied()
            .map(u32::from_le_bytes)
            .collect()
    }

    #[test]
    fn stable_both_ways_with_gaps_and_missing_values() {
        let keys: Vec<_> = [8_192u32, 1, 1, 0, 9, 0, 8_192]
            .into_iter()
            .cycle()
            .take(5_000)
            .collect();
        for descending in [false, true] {
            let mut bytes = pack(&keys);
            let result = unsafe {
                j365_order_ranks(
                    bytes.as_mut_ptr(),
                    bytes.len(),
                    keys.len(),
                    MAX_RANKS,
                    descending,
                )
            };
            assert_eq!(result, 1);
            let mut expected: Vec<_> = (0..keys.len() as u32).collect();
            expected.sort_by_key(|&i| {
                let k = keys[i as usize];
                if k == 0 {
                    u32::MAX
                } else if descending {
                    u32::MAX - k
                } else {
                    k
                }
            });
            assert_eq!(unpack(&bytes), expected);
        }
    }

    #[test]
    fn distribution_preserves_input_and_overwrites_every_output_slot() {
        let keys = [3, 0, 1, 3, 1, 0, 3];
        let mut bytes = pack(&keys);
        bytes.resize((keys.len() + 10) * 4, 0xab);
        let status = unsafe { j365_distribution(bytes.as_mut_ptr(), bytes.len(), keys.len(), 4) };
        assert_eq!(status, 1);
        let words = unpack(&bytes);
        assert_eq!(&words[..7], &keys);
        assert_eq!(&words[7..12], &[2, 2, 0, 3, 0]);
        assert_eq!(&words[12..], &[1, 2, u32::MAX, 0, u32::MAX]);
    }

    #[test]
    fn invalid_codes_do_not_change_the_callers_buffer() {
        let mut values = vec![1; 5_000];
        // Even a value that would truncate to a valid u16 must be rejected.
        values[4_999] = 65_537;
        let mut bytes = pack(&values);
        assert_eq!(
            unsafe { j365_order_ranks(bytes.as_mut_ptr(), bytes.len(), 5_000, 1, false) },
            0
        );
        assert_eq!(unpack(&bytes), values);
        values.extend([11, 22, 33, 44]);
        let mut bytes = pack(&values);
        assert_eq!(
            unsafe { j365_distribution(bytes.as_mut_ptr(), bytes.len(), 5_000, 1) },
            0
        );
        assert_eq!(unpack(&bytes), values);
    }

    #[test]
    fn dimensions_are_checked_before_calculating_buffer_sizes() {
        let mut bytes = vec![0xba; 20_000];
        for (len, rows, ranks) in [
            (19_999, 5_000, 1),
            (19_996, 4_999, 1),
            (0, 0, 1),
            (20_000, 5_000, 0),
            (20_000, 5_000, MAX_RANKS + 1),
            (20_000, usize::MAX, usize::MAX),
        ] {
            assert_eq!(
                unsafe { j365_order_ranks(bytes.as_mut_ptr(), len, rows, ranks, true) },
                0
            );
        }
        for (len, rows, ranks) in [
            (19, 1, 1),
            (21, 1, 1),
            (16, 0, 1),
            (12, 1, 0),
            (20, 1, usize::MAX),
            (20, usize::MAX, 1),
        ] {
            assert_eq!(
                unsafe { j365_distribution(bytes.as_mut_ptr(), len, rows, ranks) },
                0
            );
        }
        assert!(bytes.iter().all(|&b| b == 0xba));
    }
}
