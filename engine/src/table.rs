//! Sort numeric and ISO date columns without serializing report rows or identifiers.
//! Input and output share the caller's allocation. No pointers survive a call.

const MAX_ROWS: usize = 500_000;
// UTC, a numeric offset, and up to nine fractional digits all fit with padding.
const ISO_WIDTH: usize = 36;

fn write_indices(bytes: &mut [u8], indices: Vec<u32>) {
    let (output, _) = bytes.as_chunks_mut::<4>();
    for (out, index) in output.iter_mut().zip(indices) {
        *out = index.to_le_bytes();
    }
}

/// Each key is a finite number or NaN for a missing measurement. Negate the
/// numbers for descending order, keeping missing values last in both directions.
fn order(bytes: &mut [u8], descending: bool) {
    let (input, _) = bytes.as_chunks::<8>();
    let keys: Vec<f64> = input
        .iter()
        .map(|&chunk| {
            let value = f64::from_le_bytes(chunk);
            if value.is_nan() {
                f64::INFINITY
            } else if descending {
                -value
            } else {
                value
            }
        })
        .collect();
    let mut indices: Vec<u32> = (0..keys.len() as u32).collect();
    // Stable sort preserves the original order of ties, including +0 and -0.
    indices.sort_by(|&a, &b| keys[a as usize].partial_cmp(&keys[b as usize]).unwrap());
    write_indices(bytes, indices);
}

/// Replace the first half of an f64 buffer with the sorted row indices (u32).
/// Both formats are little-endian. Return 0 for an unsupported buffer.
///
/// # Safety
/// `ptr` must be valid for exclusive access to `len` initialized bytes.
/// Wasm callers release the original allocation with `j365_free(ptr, len)`.
#[no_mangle]
pub unsafe extern "C" fn j365_order(ptr: *mut u8, len: usize, descending: bool) -> u32 {
    if ptr.is_null() || len == 0 || len > 8 * MAX_ROWS || !len.is_multiple_of(8) {
        return 0;
    }
    order(std::slice::from_raw_parts_mut(ptr, len), descending);
    1
}

/// Preserve the table's existing literal ordering of ISO dates. ASCII bytes
/// sort as JavaScript string code units do, even across different suffixes.
/// An all-zero slot represents an unknown date and always sorts last.
fn order_iso(bytes: &mut [u8], descending: bool) {
    let (keys, _) = bytes.as_chunks::<ISO_WIDTH>();
    let mut indices: Vec<u32> = (0..keys.len() as u32).collect();
    indices.sort_by(|&a, &b| {
        let (x, y) = (&keys[a as usize], &keys[b as usize]);
        match (x[0] == 0, y[0] == 0) {
            (false, false) if descending => y.cmp(x),
            (false, false) => x.cmp(y),
            (left, right) => left.cmp(&right),
        }
    });
    write_indices(bytes, indices);
}

/// Sort zero-padded ASCII date keys in place and return one u32 index per row.
///
/// # Safety
/// `ptr` must be valid for exclusive access to `len` initialized bytes.
/// Wasm callers release the original allocation with `j365_free(ptr, len)`.
#[no_mangle]
pub unsafe extern "C" fn j365_order_iso(ptr: *mut u8, len: usize, descending: bool) -> u32 {
    if ptr.is_null() || len == 0 || len > ISO_WIDTH * MAX_ROWS || !len.is_multiple_of(ISO_WIDTH) {
        return 0;
    }
    order_iso(std::slice::from_raw_parts_mut(ptr, len), descending);
    1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sorted(input: &[f64], descending: bool) -> Vec<u32> {
        let mut bytes: Vec<u8> = input.iter().flat_map(|x| x.to_le_bytes()).collect();
        order(&mut bytes, descending);
        let (indices, _) = bytes[..input.len() * 4].as_chunks::<4>();
        indices.iter().copied().map(u32::from_le_bytes).collect()
    }

    #[test]
    fn stable_numeric_order_keeps_unknowns_last() {
        let keys = [
            f64::NAN,
            -0.0,
            3.2,
            f64::NAN,
            0.0,
            -0.5,
            3.2,
            f64::MIN,
            f64::MAX,
        ];
        assert_eq!(sorted(&keys, false), [7, 5, 1, 4, 2, 6, 8, 0, 3]);
        assert_eq!(sorted(&keys, true), [8, 2, 6, 1, 4, 5, 7, 0, 3]);
        assert_eq!(sorted(&[f64::NAN; 4], false), [0, 1, 2, 3]);
    }

    #[test]
    fn incomplete_keys_are_rejected_without_writing() {
        let mut bytes = [42u8; 7];
        assert_eq!(
            unsafe { j365_order(bytes.as_mut_ptr(), bytes.len(), false) },
            0
        );
        assert_eq!(bytes, [42; 7]);
        assert_eq!(
            unsafe { j365_order_iso(bytes.as_mut_ptr(), bytes.len(), false) },
            0
        );
        assert_eq!(bytes, [42; 7]);
    }

    #[test]
    fn iso_order_preserves_ties_prefixes_suffixes_and_missing_values() {
        let keys = [
            "",
            "2026-12-01T00:00:00Z",
            "2026-12-01",
            "2026-12-01T00:00:00.123456789-03:00",
            "2026-12-01",
            "",
            "2026-02-02",
        ];
        let sorted = |desc| {
            let mut data = vec![0; keys.len() * ISO_WIDTH];
            for (key, slot) in keys.iter().zip(data.as_chunks_mut::<ISO_WIDTH>().0) {
                slot[..key.len()].copy_from_slice(key.as_bytes());
            }
            let status = unsafe { j365_order_iso(data.as_mut_ptr(), data.len(), desc) };
            assert_eq!(status, 1);
            let (indices, _) = data[..keys.len() * 4].as_chunks::<4>();
            indices
                .iter()
                .copied()
                .map(u32::from_le_bytes)
                .collect::<Vec<_>>()
        };
        assert_eq!(sorted(false), [6, 2, 4, 3, 1, 0, 5]);
        assert_eq!(sorted(true), [1, 3, 2, 4, 6, 0, 5]);
    }
}
