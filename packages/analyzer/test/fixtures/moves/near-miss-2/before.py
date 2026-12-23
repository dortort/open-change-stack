def apply_discount(order, rate):
    subtotal = sum(line.price * line.qty for line in order.lines)
    discount = subtotal * rate
    order.total = subtotal - discount
    order.discount_applied = True
    return order
