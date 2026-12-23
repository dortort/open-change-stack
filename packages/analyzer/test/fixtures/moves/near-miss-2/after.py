def apply_tax(invoice, region):
    base = sum(entry.amount for entry in invoice.entries)
    tax = base * region.tax_rate
    invoice.grand_total = base + tax
    invoice.tax_region = region.code
    return invoice
