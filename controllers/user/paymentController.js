const Razorpay = require('razorpay')
const crypto = require('crypto')
const mongoose = require('mongoose')
const Cart = require('../../models/Cart')
const Address = require('../../models/Address')
const Order = require('../../models/Order')
const Product = require('../../models/Product')
const CategoryOffer = require('../../models/CategoryOffer')
const ProductOffer = require('../../models/ProductOffer')

const razorpay = new Razorpay({
    key_id:process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET
})


const generateOrderId = () => {
    const randomCode = crypto.randomBytes(4).toString('hex').toUpperCase()
    return `ORD-${randomCode}-TUS`
}



const createRazorpayOrder = async (req, res) => {
    try {
        const userId = req.session.user.id

        const cart = await Cart.findOne({ user: userId })
            .populate({
                path: 'items.product',
                populate: {
                    path: 'category'
                }
            })

        if (!cart || cart.items.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'Your cart is empty.'
            })
        }

        const addressId = req.session.selectedCheckoutAddress

        if (!addressId) {
            return res.status(400).json({
                success: false,
                message: 'Please select a delivery address.'
            })
        }

        const address = await Address.findOne({
            _id: addressId,
            user: userId
        })

        if (!address) {
            return res.status(400).json({
                success: false,
                message: 'Selected address is invalid.'
            })
        }

        let originalSubtotal = 0
        let subtotal = 0
        const orderItems = []

        for (const item of cart.items) {
            const product = item.product

            if (
                !product ||
                !product.isListed ||
                product.isDeleted ||
                !product.category ||
                !product.category.isListed ||
                product.category.isDeleted
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'One or more products are currently unavailable.'
                })
            }

            if (product.quantity < item.quantity) {
                return res.status(400).json({
                    success: false,
                    message: `${product.productName} does not have enough stock.`
                })
            }

            const originalPrice = product.price
            let discountedPrice = originalPrice

            const currentDate = new Date()

            const categoryOffer = await CategoryOffer.findOne({
                category: product.category._id,
                isActive: true,
                isDeleted: false,
                startDate: { $lte: currentDate },
                endDate: { $gte: currentDate }
            })

            const productOffer = await ProductOffer.findOne({
                product: product._id,
                isActive: true,
                isDeleted: false,
                startDate: { $lte: currentDate },
                endDate: { $gte: currentDate }
            })

            const categoryDiscount = categoryOffer
                ? categoryOffer.discountPercentage
                : 0

            const productDiscount = productOffer
                ? productOffer.discountPercentage
                : 0

            const highestDiscount = Math.max(categoryDiscount, productDiscount)

            if (highestDiscount > 0) {
                discountedPrice = Number(
                    (originalPrice - (originalPrice * highestDiscount / 100)).toFixed(2)
                )
            }

            const originalTotalPrice = originalPrice * item.quantity
            const totalPrice = discountedPrice * item.quantity

            originalSubtotal += originalTotalPrice
            subtotal += totalPrice

            orderItems.push({
                product: product._id,
                productName: product.productName,
                author: product.author,
                productImage: product.productImage,
                quantity: item.quantity,
                originalPrice,
                price: discountedPrice,
                discountPercentage: highestDiscount,
                totalPrice
            })
        }

        const discount = Number((originalSubtotal - subtotal).toFixed(2))
        const finalAmount = subtotal

        if (finalAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid order amount.'
            })
        }

        const orderId = generateOrderId()

        const razorpayOrder = await razorpay.orders.create({
            amount: Math.round(finalAmount * 100),
            currency: 'INR',
            receipt: orderId
        })

        const newOrder = new Order({
            user: userId,
            orderId,
            orderItems,
            shippingAddress: {
                addressType: address.addressType,
                name: address.name,
                phone: address.phone,
                altPhone: address.altPhone,
                fullAddress: address.fullAddress,
                landmark: address.landmark,
                city: address.city,
                state: address.state,
                pincode: address.pincode
            },
            subtotal: originalSubtotal,
            discount,
            finalAmount,
            paymentMethod: 'Razorpay',
            razorpayOrderId: razorpayOrder.id,
            paymentStatus: 'Pending',
            orderStatus: 'Pending'
        })

        await newOrder.save()

        return res.status(200).json({
            success: true,
            key: process.env.RAZORPAY_KEY_ID,
            razorpayOrderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            orderId: newOrder._id
        })

    } catch (error) {
        console.error('Razorpay order creation error:', error)

        return res.status(500).json({
            success: false,
            message: 'Unable to initiate payment. Please try again.'
        })
    }
}





// Retry Razorpay Payment
const retryRazorpayPayment = async (req, res) => {
    try {
        const userId = req.session.user.id
        const { orderId } = req.body

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Order ID is required.'
            })
        }

        const order = await Order.findOne({
            _id: orderId,
            user: userId,
            paymentMethod: 'Razorpay'
        })

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found.'
            })
        }

        if (
            order.paymentStatus !== 'Failed' ||
            order.orderStatus !== 'Pending'
        ) {
            return res.status(400).json({
                success: false,
                message: 'This order is not eligible for payment retry.'
            })
        }

        if (!order.finalAmount || order.finalAmount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid order amount.'
            })
        }

        const razorpayOrder = await razorpay.orders.create({
            amount: Math.round(order.finalAmount * 100),
            currency: 'INR',
            receipt: order.orderId
        })

        order.razorpayOrderId = razorpayOrder.id
        order.razorpayPaymentId = undefined
        order.paymentStatus = 'Pending'

        await order.save()

        return res.status(200).json({
            success: true,
            key: process.env.RAZORPAY_KEY_ID,
            razorpayOrderId: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            orderId: order._id
        })

    } catch (error) {
        console.error('Razorpay payment retry error:', error)

        return res.status(500).json({
            success: false,
            message: 'Unable to retry payment. Please try again.'
        })
    }
}




const verifyRazorpayPayment = async (req, res) => {
    let session

    try {
        session = await mongoose.startSession()
        const userId = req.session.user.id

        const {
            orderId,
            razorpay_payment_id,
            razorpay_order_id,
            razorpay_signature
        } = req.body

        if (
            !orderId ||
            !razorpay_payment_id ||
            !razorpay_order_id ||
            !razorpay_signature
        ) {
            return res.status(400).json({
                success: false,
                message: 'Missing payment details.'
            })
        }

        const generatedSignature = crypto
            .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
            .update(`${razorpay_order_id}|${razorpay_payment_id}`)
            .digest('hex')

        if (
            typeof razorpay_signature !== 'string' ||
            !/^[a-fA-F0-9]{64}$/.test(razorpay_signature)
        ) {
            return res.status(400).json({
                success: false,
                message: 'Invalid payment signature.'
            })
        }

        const signatureBuffer = Buffer.from(generatedSignature, 'hex')
        const receivedSignatureBuffer = Buffer.from(razorpay_signature, 'hex')

        if (
            signatureBuffer.length !== receivedSignatureBuffer.length ||
            !crypto.timingSafeEqual(
                signatureBuffer,
                receivedSignatureBuffer
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment signature verification failed.'
            })
        }

        const order = await Order.findOne({
            _id: orderId,
            user: userId,
            paymentMethod: 'Razorpay',
            razorpayOrderId: razorpay_order_id
        })

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found.'
            })
        }

        if (order.paymentStatus === 'Paid') {
            return res.status(200).json({
                success: true,
                orderId: order._id
            })
        }

        if (order.paymentStatus !== 'Pending') {
            return res.status(400).json({
                success: false,
                message: 'This order cannot be processed.'
            })
        }

        const payment = await razorpay.payments.fetch(
            razorpay_payment_id
        )

        if (
            payment.order_id !== razorpay_order_id ||
            payment.amount !== Math.round(order.finalAmount * 100) ||
            payment.currency !== 'INR' ||
            payment.status !== 'captured'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment details could not be confirmed.'
            })
        }

        await session.withTransaction(async () => {

            const currentOrder = await Order.findOne({
                _id: orderId,
                user: userId,
                paymentStatus: 'Pending'
            }).session(session)

            if (!currentOrder) {
                throw new Error('ORDER_ALREADY_PROCESSED')
            }

            for (const item of currentOrder.orderItems) {

                const product = await Product.findOne({
                    _id: item.product,
                    isListed: true,
                    isDeleted: false
                }).populate('category').session(session)

                if (
                    !product ||
                    !product.category ||
                    !product.category.isListed ||
                    product.category.isDeleted
                ) {
                    throw new Error('PRODUCT_UNAVAILABLE')
                }

                const stockUpdate = await Product.updateOne(
                    {
                        _id: item.product,
                        quantity: { $gte: item.quantity },
                        isListed: true,
                        isDeleted: false
                    },
                    {
                        $inc: { quantity: -item.quantity }
                    },
                    { session }
                )

                if (stockUpdate.modifiedCount !== 1) {
                    throw new Error('INSUFFICIENT_STOCK')
                }
            }

            currentOrder.razorpayPaymentId = razorpay_payment_id
            currentOrder.paymentStatus = 'Paid'
            currentOrder.orderStatus = 'Confirmed'

            await currentOrder.save({ session })

            await Cart.updateOne(
                { user: userId },
                {
                    $pull: {
                        items: {
                            product: {
                                $in: currentOrder.orderItems.map(
                                    item => item.product
                                )
                            }
                        }
                    }
                },
                { session }
            )
        })

        return res.status(200).json({
            success: true,
            orderId: order._id
        })

    } catch (error) {
        console.error('Razorpay payment verification error:', error)

        return res.status(500).json({
            success: false,
            message: 'Unable to complete payment verification. Please contact support.'
        })

    } finally {
        if (session) {
            await session.endSession()
        }
    }
}




const handleRazorpayPaymentFailure = async (req, res) => {
    try {
        const userId = req.session.user.id

        const {
            orderId,
            razorpayPaymentId
        } = req.body

        if (!orderId || !razorpayPaymentId) {
            return res.status(400).json({
                success: false,
                message: 'Missing payment details.'
            })
        }

        const order = await Order.findOne({
            _id: orderId,
            user: userId,
            paymentMethod: 'Razorpay'
        })

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found.'
            })
        }

        if (order.paymentStatus === 'Paid') {
            return res.status(400).json({
                success: false,
                message: 'This order has already been paid.'
            })
        }

        const payment = await razorpay.payments.fetch(
            razorpayPaymentId
        )

        if (
            payment.order_id !== order.razorpayOrderId ||
            payment.status !== 'failed'
        ) {
            return res.status(400).json({
                success: false,
                message: 'Payment failure could not be confirmed.'
            })
        }

        order.razorpayPaymentId = razorpayPaymentId
        order.paymentStatus = 'Failed'

        await order.save()

        return res.status(200).json({
            success: true,
            orderId: order._id
        })

    } catch (error) {
        console.error('Razorpay payment failure error:', error)

        return res.status(500).json({
            success: false,
            message: 'Unable to update payment status.'
        })
    }
}





module.exports = {
    createRazorpayOrder,
    retryRazorpayPayment ,
    verifyRazorpayPayment,
    handleRazorpayPaymentFailure
}