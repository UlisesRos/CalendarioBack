// ¿El usuario tiene la inscripción bloqueada por no haber pagado?
// La cuota del mes en curso se exige a partir del día 12; si debe algún mes anterior,
// sigue bloqueado desde el día 1 hasta que lo pague. Nunca aplica a los admins.
const { mesesAdeudados } = require('../utils/deuda');

const debeAbonarParaInscribirse = (user, fecha = new Date()) => {
    if (!user || user.role === 'admin') return false;
    if (mesesAdeudados(user).length > 0) return true;
    if (fecha.getDate() < 12) return false;
    return !user.pago;
};

const checkPaymentRestriction = (req, res, next) => {
    // Bloquear si el pago está pendiente
    if (debeAbonarParaInscribirse(req.user)) {
        const adeudados = mesesAdeudados(req.user);
        return res.status(403).json({
            msg: adeudados.length > 0
                ? 'Tenés cuotas de meses anteriores sin abonar. No podés inscribirte en el calendario.'
                : 'Tu cuota del mes no está abonada. No podés inscribirte en el calendario.',
            mesesAdeudados: adeudados,
            code: 'PAYMENT_REQUIRED'
        });
    }

    next();
};

module.exports = checkPaymentRestriction;
module.exports.debeAbonarParaInscribirse = debeAbonarParaInscribirse;
