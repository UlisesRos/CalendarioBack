// Los meses se identifican con la clave 'YYYY-MM' (ordenable alfabéticamente).
const claveMes = (fecha = new Date()) =>
    `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`;

const claveMesAnterior = (fecha = new Date()) =>
    claveMes(new Date(fecha.getFullYear(), fecha.getMonth() - 1, 1));

// Mes que cubre un pago. Los pagos viejos no tienen `mes`: cuentan para el mes en que se hicieron.
const mesDePago = (pago) => pago.mes || claveMes(new Date(pago.fecha));

// Meses anteriores impagos, del más viejo al más nuevo
const mesesAdeudados = (user) => [...(user?.mesesAdeudados || [])].sort();

// Cierre del mes que terminó: a quien no lo pagó le queda como deuda y todos arrancan
// el mes nuevo sin pagar. `ultimoCierre` evita que una segunda ejecución del mismo cierre
// (dos instancias del servidor, por ejemplo) marque como deudores a los que sí pagaron.
const cerrarMes = async (User, fecha = new Date()) => {
    const mes = claveMesAnterior(fecha);
    const reinicio = { pago: false, fechaPago: '-', ultimoCierre: mes };

    await User.updateMany(
        { role: { $ne: 'admin' }, pago: { $ne: true }, ultimoCierre: { $ne: mes } },
        { $addToSet: { mesesAdeudados: mes }, $set: reinicio }
    );
    await User.updateMany({ ultimoCierre: { $ne: mes } }, { $set: reinicio });
};

module.exports = { claveMes, claveMesAnterior, mesDePago, mesesAdeudados, cerrarMes };
