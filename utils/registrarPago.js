const mongoose = require('mongoose');
const User = require('../models/User');
const { claveMes, mesesAdeudados } = require('./deuda');

/**
 * Registra un pago de un usuario con idempotencia
 * Evita procesar el mismo pago dos veces si llega duplicado
 * Cada pago cubre un mes: primero el adeudado más viejo y, si no debe ninguno, el actual
 */
async function registrarPago(userId, monto, metodo, paymentId) {
    const session = await mongoose.startSession();
    session.startTransaction();
    
    try {
        // Verifica que el userId sea un ObjectId válido
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            throw new Error('ID de usuario no válido');
        }

        // Busca al usuario en la base de datos
        const usuario = await User.findById(userId).session(session);

        // Si el usuario no existe, lanza un error
        if (!usuario) {
            throw new Error('Usuario no encontrado');
        }

        // Obtiene la fecha actual y la formatea
        const currentDate = new Date();
        const options = { year: 'numeric', month: '2-digit', day: '2-digit' };
        const formattedDate = currentDate.toLocaleDateString('es-AR', options);

        console.log('👤 Usuario:', usuario.username);
        console.log('📅 Fecha de pago:', formattedDate);
        console.log('💰 Monto:', monto);
        console.log('🔧 Método de pago:', metodo);

        // IDEMPOTENCIA: el mismo ID de Mercado Pago es el mismo pago. Si falta el ID en alguno
        // de los dos, se considera duplicado cuando es del mismo día y método. Así, quien debe
        // varios meses puede pagarlos el mismo día.
        const pagoDuplicado = usuario.historialPagos.find(p => {
            if (paymentId && p.paymentId) return p.paymentId === String(paymentId);
            return p.metodo === metodo && new Date(p.fecha).toDateString() === currentDate.toDateString();
        });

        if (pagoDuplicado) {
            console.log('ℹ️ El pago ya estaba registrado, evitando duplicado');
            await session.abortTransaction();
            session.endSession();
            return usuario;
        }

        // Actualiza los campos del usuario
        const [mesMasViejo] = mesesAdeudados(usuario);
        if (mesMasViejo) {
            usuario.mesesAdeudados = usuario.mesesAdeudados.filter(m => m !== mesMasViejo);
        } else {
            usuario.fechaPago = formattedDate;
            usuario.pago = true;
            usuario.metodopago = metodo;
        }

        // Agrega el pago al historial de pagos
        usuario.historialPagos.push({
            fecha: new Date(),
            monto,
            metodo,
            mes: mesMasViejo || claveMes(currentDate),
            ...(paymentId ? { paymentId: String(paymentId) } : {}),
        });

        // Guarda los cambios en la base de datos
        const usuarioActualizado = await usuario.save({ session });
        
        await session.commitTransaction();
        session.endSession();

        console.log('✅ Pago registrado exitosamente');
        return usuarioActualizado;

    } catch (error) {
        await session.abortTransaction();
        session.endSession();
        
        console.error('❌ Error registrando el pago:', error.message);
        throw error;
    }
}

module.exports = registrarPago;