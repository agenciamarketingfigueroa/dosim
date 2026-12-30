(() => {
  function isValidTime(value) {
    return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  }

  function compare(left, right) {
    const dateOrder = left.deliveryDate.localeCompare(right.deliveryDate);
    if (dateOrder) return dateOrder;

    const leftTime = isValidTime(left.deliveryTime) ? left.deliveryTime : null;
    const rightTime = isValidTime(right.deliveryTime) ? right.deliveryTime : null;
    if (leftTime && rightTime) return leftTime.localeCompare(rightTime) || left.number - right.number;
    if (leftTime !== rightTime) return leftTime ? -1 : 1;
    return left.number - right.number;
  }

  globalThis.DoSimOrderSchedule = Object.freeze({ isValidTime, compare });
})();
