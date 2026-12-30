<?php
/**
 * The Italian Pantry POS - Server-Side Pricing & GST Calculation Engine
 * Supports GST-exclusive and GST-inclusive modes with proportional discounts.
 */

function posCalculateOrderTotals($items, $discountType = 'none', $discountValue = 0, $taxInclusive = false) {
    $subtotal = 0.0;
    $preparedItems = [];

    foreach ($items as $item) {
        $unitPrice = max(0.0, (float)($item['unit_price'] ?? 0));
        $qty = max(1, (int)($item['qty'] ?? 1));
        $gstRate = max(0.0, min(28.0, (float)($item['gst_rate'] ?? 5.0)));
        $lineGross = round($unitPrice * $qty, 2);
        $subtotal += $lineGross;

        $preparedItems[] = array_merge($item, [
            'unit_price' => round($unitPrice, 2),
            'qty' => $qty,
            'gst_rate' => round($gstRate, 2),
            'line_total' => $lineGross,
        ]);
    }

    $subtotal = round($subtotal, 2);
    $discountType = in_array($discountType, ['none', 'percent', 'flat'], true) ? $discountType : 'none';
    $discountValue = max(0.0, (float)$discountValue);

    $discountAmount = 0.0;
    if ($subtotal > 0) {
        if ($discountType === 'percent') {
            $discountValue = min(100.0, $discountValue);
            $discountAmount = round($subtotal * ($discountValue / 100.0), 2);
        } elseif ($discountType === 'flat') {
            $discountAmount = round(min($subtotal, $discountValue), 2);
        }
    }

    $taxableTotal = 0.0;
    $cgstTotal = 0.0;
    $sgstTotal = 0.0;
    $remainingDiscount = $discountAmount;
    $count = count($preparedItems);

    foreach ($preparedItems as $idx => $line) {
        $lineGross = $line['line_total'];
        if ($subtotal > 0 && $discountAmount > 0) {
            if ($idx === $count - 1) {
                $lineDiscount = round($remainingDiscount, 2);
            } else {
                $lineDiscount = round($discountAmount * ($lineGross / $subtotal), 2);
                $remainingDiscount -= $lineDiscount;
            }
        } else {
            $lineDiscount = 0.0;
        }

        $netLine = max(0.0, round($lineGross - $lineDiscount, 2));
        $rate = $line['gst_rate'];

        if ($taxInclusive) {
            $taxable = $rate > 0 ? round($netLine / (1.0 + ($rate / 100.0)), 2) : $netLine;
            $tax = round($netLine - $taxable, 2);
        } else {
            $taxable = $netLine;
            $tax = round($netLine * ($rate / 100.0), 2);
        }

        $cgst = round($tax / 2.0, 2);
        $sgst = round($tax - $cgst, 2);

        $taxableTotal += $taxable;
        $cgstTotal += $cgst;
        $sgstTotal += $sgst;
    }

    $taxableTotal = round($taxableTotal, 2);
    $cgstTotal = round($cgstTotal, 2);
    $sgstTotal = round($sgstTotal, 2);

    $preRound = $taxInclusive
        ? round($subtotal - $discountAmount, 2)
        : round($taxableTotal + $cgstTotal + $sgstTotal, 2);

    $grandTotal = round($preRound, 0);
    $roundOff = round($grandTotal - $preRound, 2);

    return [
        'items' => $preparedItems,
        'subtotal' => $subtotal,
        'discount_type' => $discountType,
        'discount_value' => round($discountValue, 2),
        'discount_amount' => $discountAmount,
        'taxable_amount' => $taxableTotal,
        'cgst_amount' => $cgstTotal,
        'sgst_amount' => $sgstTotal,
        'round_off' => $roundOff,
        'grand_total' => $grandTotal,
        'tax_inclusive' => $taxInclusive ? 1 : 0,
    ];
}
