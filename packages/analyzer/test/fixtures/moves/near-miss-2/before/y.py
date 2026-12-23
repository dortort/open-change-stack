def apply_discount(order, rate, minimum):
    subtotal = sum(line.price * line.qty for line in order.lines)
    if subtotal < minimum:
        return order
    discount = subtotal * rate
    order.total = subtotal - discount
    order.discount_applied = True
    return order
