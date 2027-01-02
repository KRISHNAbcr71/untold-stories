const mongoose = require('mongoose')
const crypto = require('crypto')
const PDFDocument = require('pdfkit')
const Order = require('../../models/Order')
const Cart = require('../../models/Cart')
const Address = require('../../models/Address')
const Product = require('../../models/Product')
const Category = require('../../models/Category')
const CategoryOffer = require('../../models/CategoryOffer')
const ProductOffer = require('../../models/ProductOffer')
const User = require('../../models/User')



const generateOrderId = () => {
    const randomCode = crypto.randomBytes(4).toString('hex').toUpperCase()
    return `ORD-${randomCode}-TUS`
}



const placeOrder = async (req, res) => {
    let session
    let createdOrderId

    try {
        session = await mongoose.startSession()

        await session.withTransaction(async () => {
            const userId = req.session.user.id
            const cart = await Cart.findOne({
                user: userId
            })
                .populate('items.product')
                .session(session)

            if (!cart || cart.items.length === 0) {
                const error = new Error('Your cart is empty')
                error.statusCode = 400
                throw error
            }

            const addressId = req.session.selectedCheckoutAddress

            const address = await Address.findOne({
                _id: addressId,
                user: userId
            }).session(session)

            if (!address) {
                const error = new Error('Please select a valid delivery address')
                error.statusCode = 400
                throw error
            }

            for (const item of cart.items) {
                const product = item.product

                if (!product || !product.isListed || product.isDeleted) {
                    const error = new Error('One or more products are no longer available')
                    error.statusCode = 400
                    throw error
                }

                if (product.quantity < item.quantity) {
                    const error = new Error(`Insufficient stock for ${product.productName}`)
                    error.statusCode = 400
                    throw error
                }

                const category = await Category.findById(product.category).session(session)

                if (!category || !category.isListed || category.isDeleted) {
                    const error = new Error(`${product.productName} is no longer available`)
                    error.statusCode = 400
                    throw error
                }
            }

            const orderItems = []
            let originalSubtotal = 0
            let subtotal = 0

            for (const item of cart.items) {
                const product = item.product
                const originalPrice = product.price
                let discountedPrice = originalPrice
                const currentDate = new Date()

                const categoryOffer = await CategoryOffer.findOne({
                    category: product.category,
                    isActive: true,
                    isDeleted: false,
                    startDate: { $lte: currentDate },
                    endDate: { $gte: currentDate }
                }).session(session)

                const productOffer = await ProductOffer.findOne({
                    product: product._id,
                    isActive: true,
                    isDeleted: false,
                    startDate: { $lte: currentDate },
                    endDate: { $gte: currentDate }
                }).session(session)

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

            const totalDiscount = Number((originalSubtotal - subtotal).toFixed(2))

            for (const item of cart.items) {
                const stockUpdate = await Product.updateOne(
                    {
                        _id: item.product._id,
                        isListed: true,
                        isDeleted: false,
                        quantity: { $gte: item.quantity }
                    },
                    {
                        $inc: {
                            quantity: -item.quantity
                        }
                    },
                    { session }
                )

                if (stockUpdate.matchedCount === 0) {
                    const error = new Error(
                        `${item.product.productName} is no longer available or has insufficient stock`
                    )
                    error.statusCode = 400
                    throw error
                }
            }

            const shippingAddress = {
                addressType: address.addressType,
                name: address.name,
                phone: address.phone,
                altPhone: address.altPhone,
                fullAddress: address.fullAddress,
                landmark: address.landmark,
                city: address.city,
                state: address.state,
                pincode: address.pincode
            }

            const discount = totalDiscount
            const finalAmount = subtotal

            const [order] = await Order.create(
                [{
                    user: userId,
                    orderId: generateOrderId(),
                    orderItems,
                    shippingAddress,
                    subtotal: originalSubtotal,
                    discount,
                    finalAmount,
                    paymentMethod: 'COD',
                    paymentStatus: 'Pending',
                    orderStatus: 'Confirmed'
                }], { session }
            )

            cart.items = []
            await cart.save({ session })
            createdOrderId = order._id
        })

        return res.status(201).json({
            success: true,
            message: 'Order placed successfully',
            orderId: createdOrderId
        })


    } catch (error) {
        console.error('Order placement error:', error)
        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Something went wrong while placing your order'
        })

    } finally {
        if (session) {
            await session.endSession()
        }
    }
}



const loadOrderSuccess = async (req, res) => {
    try {
        const order = await Order.findOne({
            _id: req.params.id,
            user: req.session.user.id
        })

        if (!order) {
            return res.status(404).render('404')
        }

        res.render('order-success', { order })

    } catch (error) {
        console.error('Order success page error:', error)
        res.status(500).render('500')
    }
}



const loadOrderFailure = async (req, res) => {
    try {
        const order = await Order.findOne({
            _id: req.params.id,
            user: req.session.user.id
        })

        if (!order) {
            return res.status(404).render('404')
        }

        res.render('order-failure', { order })

    } catch (error) {
        console.error('Order failure page error:', error)
        res.status(500).render('500')
    }
}




const loadMyOrders = async (req, res) => {
    try {
        const userId = req.session.user.id
        const search = req.query.search?.trim() || ''
        const currentPage = Math.max(1, parseInt(req.query.page) || 1)
        const limit = 2
        const skip = (currentPage - 1) * limit

        const query = {
            user: userId
        }

        if (search) {
            query.orderId = {
                $regex: search,
                $options: 'i'
            }
        }

        const totalOrders = await Order.countDocuments(query)
        const totalPages = Math.ceil(totalOrders / limit)

        const orders = await Order.find(query)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)

        const user = await User.findById(userId)

        res.render('orders', {
            orders,
            user,
            search,
            currentPage,
            totalPages,
            totalOrders
        })

    } catch (error) {
        console.error('Error loading orders:', error)
        res.redirect('/500')
    }
}



const loadOrderDetails = async (req, res) => {
    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId

        const order = await Order.findOne({
            orderId: orderId,
            user: userId
        })

        if (!order) {
            return res.status(404).render('404')
        }

        res.render('order-details', {
            order,
            returnReasons: [
                'Received a damaged book',
                'Received the wrong book',
                'Book condition not as expected',
                'Missing pages or printing issues',
                'Other'
            ]
        })

    } catch (error) {
        console.error('Error loading order details:', error)
        res.status(500).render('500')
    }
}





const cancelOrder = async (req, res) => {
    const session = await mongoose.startSession()

    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId
        const cancellationReason = req.body.cancellationReason
        const otherCancellationReason = req.body.otherCancellationReason

        const allowedReasons = [
            'Ordered by mistake',
            'Found a better price elsewhere',
            'Delivery is taking too long',
            'Want to change or update my order',
            'No longer need this product',
            'Other'
        ]

        if (!allowedReasons.includes(cancellationReason)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid cancellation reason'
            })
        }

        let finalCancellationReason = cancellationReason

        if (cancellationReason === 'Other') {
            if (
                typeof otherCancellationReason !== 'string' ||
                !otherCancellationReason.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a cancellation reason'
                })
            }

            finalCancellationReason = otherCancellationReason.trim()

            if (finalCancellationReason.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Cancellation reason cannot exceed 500 characters'
                })
            }
        }

        await session.withTransaction(async () => {
            const order = await Order.findOne({
                orderId,
                user: userId
            }).session(session)

            if (!order) {
                const error = new Error('Order not found')
                error.statusCode = 404
                throw error
            }

            if (!['Confirmed', 'Packed'].includes(order.orderStatus)) {
                const error = new Error(
                    'This order can no longer be cancelled'
                )
                error.statusCode = 400
                throw error
            }

            const updateResult = await Order.updateOne(
                {
                    _id: order._id,
                    user: userId,
                    orderStatus: { $in: ['Confirmed', 'Packed'] }
                },
                {
                    $set: {
                        orderStatus: 'Cancelled',
                        cancellationReason: finalCancellationReason
                    }
                },
                { session }
            )

            if (updateResult.modifiedCount === 0) {
                const error = new Error(
                    'This order can no longer be cancelled'
                )
                error.statusCode = 400
                throw error
            }

            for (const item of order.orderItems) {

                const alreadyCancelled = order.cancelledItems.some(
                    cancelledItem =>
                        cancelledItem.orderItemId.toString() === item._id.toString()
                )

                if (alreadyCancelled) {
                    continue
                }

                order.cancelledItems.push({
                    orderItemId: item._id,
                    product: item.product,
                    productName: item.productName,
                    quantity: item.quantity,
                    price: item.price,
                    totalPrice: item.totalPrice,
                    reason: finalCancellationReason
                })

                const stockUpdate = await Product.updateOne(
                    { _id: item.product },
                    {
                        $inc: {
                            quantity: item.quantity
                        }
                    },
                    { session }
                )

                if (stockUpdate.matchedCount === 0) {
                    throw new Error(
                        'Unable to restore stock for a product in this order'
                    )
                }
            }

            await order.save({ session })

        })

        return res.status(200).json({
            success: true,
            message: 'Your order has been cancelled successfully'
        })

    } catch (error) {
        console.error('Order cancellation error:', error)

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : 'Something went wrong while cancelling your order'
        })

    } finally {
        await session.endSession()
    }
}




const cancelItem = async (req, res) => {
    const session = await mongoose.startSession()

    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId
        const orderItemId = req.params.orderItemId
        const cancellationReason = req.body.cancellationReason
        const otherCancellationReason = req.body.otherCancellationReason

        const allowedReasons = [
            'Ordered by mistake',
            'Found a better price elsewhere',
            'Delivery is taking too long',
            'Want to change or update my order',
            'No longer need this product',
            'Other'
        ]

        if (!allowedReasons.includes(cancellationReason)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid cancellation reason'
            })
        }

        let finalCancellationReason = cancellationReason

        if (cancellationReason === 'Other') {
            if (
                typeof otherCancellationReason !== 'string' ||
                !otherCancellationReason.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a cancellation reason'
                })
            }

            finalCancellationReason = otherCancellationReason.trim()

            if (finalCancellationReason.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Cancellation reason cannot exceed 500 characters'
                })
            }
        }

        if (!mongoose.Types.ObjectId.isValid(orderItemId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid order item'
            })
        }

        await session.withTransaction(async () => {
            const order = await Order.findOne({
                orderId,
                user: userId
            }).session(session)

            if (!order) {
                const error = new Error('Order not found')
                error.statusCode = 404
                throw error
            }

            if (!['Confirmed', 'Packed'].includes(order.orderStatus)) {
                const error = new Error(
                    'Items in this order can no longer be cancelled'
                )
                error.statusCode = 400
                throw error
            }

            const orderItem = order.orderItems.id(orderItemId)

            if (!orderItem) {
                const error = new Error('Order item not found')
                error.statusCode = 404
                throw error
            }

            const alreadyCancelled = order.cancelledItems.some(
                item => item.orderItemId.toString() === orderItemId
            )

            if (alreadyCancelled) {
                const error = new Error('This item has already been cancelled')
                error.statusCode = 400
                throw error
            }

            order.cancelledItems.push({
                orderItemId: orderItem._id,
                product: orderItem.product,
                productName: orderItem.productName,
                quantity: orderItem.quantity,
                price: orderItem.price,
                totalPrice: orderItem.totalPrice,
                reason: finalCancellationReason
            })

            const stockUpdate = await Product.updateOne(
                { _id: orderItem.product },
                {
                    $inc: {
                        quantity: orderItem.quantity
                    }
                },
                { session }
            )

            if (stockUpdate.matchedCount === 0) {
                throw new Error(
                    'Unable to restore stock for this product'
                )
            }

            const activeItems = order.orderItems.filter(item => {
                return !order.cancelledItems.some(
                    cancelledItem =>
                        cancelledItem.orderItemId.toString() ===
                        item._id.toString()
                )
            })

            const originalSubtotal = activeItems.reduce(
                (total, item) => {
                    const originalPrice = item.originalPrice ?? item.price

                    return total + (originalPrice * item.quantity)
                },
                0
            )

            const remainingDiscount = activeItems.reduce(
                (total, item) => {
                    const originalPrice = item.originalPrice ?? item.price
                    const itemDiscount = (originalPrice - item.price) * item.quantity

                    return total + itemDiscount
                },
                0
            )

            order.subtotal = Number(originalSubtotal.toFixed(2))
            order.discount = Number(remainingDiscount.toFixed(2))

            order.finalAmount = Number((
                order.subtotal -
                order.discount +
                order.shippingCharge +
                order.tax
            ).toFixed(2))

            const allItemsCancelled = activeItems.length === 0

            if (allItemsCancelled) {
                order.orderStatus = 'Cancelled'
            }

            await order.save({ session })
        })

        return res.status(200).json({
            success: true,
            message: 'The item has been cancelled successfully'
        })

    } catch (error) {
        console.error('Item cancellation error:', error)

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.statusCode
                ? error.message
                : 'Something went wrong while cancelling this item'
        })

    } finally {
        await session.endSession()
    }
}




const requestOrderReturn = async (req, res) => {
    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId
        const returnReason = req.body.returnReason
        const otherReturnReason = req.body.otherOrderReturnReason

        const allowedReasons = [
            'Received a damaged book',
            'Received the wrong book',
            'Book condition not as expected',
            'Missing pages or printing issues',
            'Other'
        ]

        if (!allowedReasons.includes(returnReason)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid return reason'
            })
        }

        let finalReturnReason = returnReason

        if (returnReason === 'Other') {
            if (
                typeof otherReturnReason !== 'string' ||
                !otherReturnReason.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a return reason'
                })
            }

            finalReturnReason = otherReturnReason.trim()

            if (finalReturnReason.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Return reason cannot exceed 500 characters'
                })
            }
        }

        const order = await Order.findOne({
            orderId,
            user: userId
        })

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            })
        }

        if (order.orderStatus !== 'Delivered') {
            return res.status(400).json({
                success: false,
                message: 'Only delivered orders can be returned'
            })
        }

        const eligibleItems = order.orderItems.filter((item) => {

            const isCancelled = order.cancelledItems.some(
                cancelledItem =>
                    cancelledItem.orderItemId.toString() === item._id.toString()
            )

            return !isCancelled && item.returnStatus === 'Not Requested'
        })

        if (eligibleItems.length === 0) {
            return res.status(400).json({
                success: false,
                message: 'No eligible items available for return'
            })
        }

        eligibleItems.forEach((item) => {
            item.returnStatus = 'Return Requested'
            item.returnRequestType = 'Order'
            item.returnReason = finalReturnReason
            item.returnRequestedAt = new Date()
        })

        await order.save()

        return res.status(200).json({
            success: true,
            message: `Return requests submitted successfully for ${eligibleItems.length} item(s)`
        })

    } catch (error) {
        console.error('Whole-order return request error:', error)

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while submitting your return request'
        })
    }
}




const requestReturn = async (req, res) => {
    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId
        const orderItemId = req.params.orderItemId
        const returnReason = req.body.returnReason
        const otherReturnReason = req.body.otherReturnReason

        const allowedReasons = [
            'Received a damaged book',
            'Received the wrong book',
            'Book condition not as expected',
            'Missing pages or printing issues',
            'Other'
        ]

        if (!allowedReasons.includes(returnReason)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid return reason'
            })
        }

        let finalReturnReason = returnReason

        if (returnReason === 'Other') {
            if (
                typeof otherReturnReason !== 'string' ||
                !otherReturnReason.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Please provide a return reason'
                })
            }

            finalReturnReason = otherReturnReason.trim()

            if (finalReturnReason.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: 'Return reason cannot exceed 500 characters'
                })
            }
        }

        if (!mongoose.Types.ObjectId.isValid(orderItemId)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid order item'
            })
        }

        const order = await Order.findOne({
            orderId,
            user: userId
        })

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            })
        }

        if (order.orderStatus !== 'Delivered') {
            return res.status(400).json({
                success: false,
                message: 'Only delivered orders can be returned'
            })
        }

        const orderItem = order.orderItems.id(orderItemId)

        if (!orderItem) {
            return res.status(404).json({
                success: false,
                message: 'Order item not found'
            })
        }

        const alreadyCancelled = order.cancelledItems.some(
            item => item.orderItemId.toString() === orderItemId
        )

        if (alreadyCancelled) {
            return res.status(400).json({
                success: false,
                message: 'Cancelled items cannot be returned'
            })
        }

        if (orderItem.returnStatus !== 'Not Requested') {
            return res.status(400).json({
                success: false,
                message: 'A return request has already been submitted for this item'
            })
        }

        orderItem.returnStatus = 'Return Requested'
        orderItem.returnRequestType = 'Item'
        orderItem.returnReason = finalReturnReason
        orderItem.returnRequestedAt = new Date()

        await order.save()

        return res.status(200).json({
            success: true,
            message: 'Your return request has been submitted successfully'
        })

    } catch (error) {
        console.error('Return request error:', error)

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while submitting your return request'
        })
    }
}




const downloadInvoice = async (req, res) => {
    try {
        const userId = req.session.user.id
        const orderId = req.params.orderId

        // Find the order and verify ownership
        const order = await Order.findOne({
            orderId: orderId,
            user: userId
        })

        if (!order) {
            return res.status(404).render('404')
        }

        // Create PDF document
        const doc = new PDFDocument({
            size: 'A4',
            margin: 50
        })

        // Set PDF response headers
        res.setHeader('Content-Type', 'application/pdf')
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="${order.orderId}.pdf"`
        )

        doc.pipe(res)

        // Helper for currency formatting
        const formatAmount = (amount) => {
            return `Rs. ${Number(amount).toFixed(2)}`
        }

        // Invoice heading
        doc.fontSize(22)
            .font('Helvetica-Bold')
            .text('THE UNTOLD STORIES', { align: 'center' })

        doc.moveDown(0.3)

        doc.fontSize(10)
            .font('Helvetica')
            .text('BOOKSTORE', { align: 'center' })

        doc.moveDown(1)

        doc.fontSize(18)
            .font('Helvetica-Bold')
            .text('INVOICE', { align: 'center' })

        doc.moveDown(1.5)


        // Invoice To and Invoice Details - Two Column Layout
        const sectionY = doc.y
        const leftX = 50
        const rightX = 350
        const leftWidth = 240
        const rightWidth = 195

        // Left Column - Invoice To
        doc.font('Helvetica-Bold')
            .fontSize(10)
            .fillColor('#80766e')
            .text('INVOICE TO', leftX, sectionY)

        const addressLines = [
            order.shippingAddress.name,
            order.shippingAddress.fullAddress,
            order.shippingAddress.landmark
                ? `Landmark: ${order.shippingAddress.landmark}`
                : null,
            `${order.shippingAddress.city}, ${order.shippingAddress.state} - ${order.shippingAddress.pincode}`,
            `Phone: ${order.shippingAddress.phone}`,
            order.shippingAddress.altPhone
                ? `Alternate Phone: ${order.shippingAddress.altPhone}`
                : null
        ].filter(Boolean)

        const addressText = addressLines.join('\n')

        doc.font('Helvetica')
            .fontSize(10)
            .fillColor('#73685e')
            .text(addressText, leftX, sectionY + 20, {
                width: leftWidth,
                lineGap: 4
            })

        const leftEndY = doc.y

        // Right Column - Invoice Details
        doc.font('Helvetica-Bold')
            .fontSize(10)
            .fillColor('#80766e')
            .text('INVOICE DETAILS', rightX, sectionY, {
                width: rightWidth,
                align: 'right'
            })

        const invoiceDetails = [
            `Order ID: ${order.orderId}`,
            `Date: ${new Date(order.createdAt).toLocaleDateString('en-IN')}`,
            `Payment: ${order.paymentMethod}`,
            `Payment Status: ${order.paymentStatus}`
        ].join('\n')

        doc.font('Helvetica')
            .fontSize(10)
            .fillColor('#73685e')
            .text(invoiceDetails, rightX, sectionY + 20, {
                width: rightWidth,
                align: 'right',
                lineGap: 4
            })

        // Order Status
        doc.font('Helvetica')
            .fontSize(10)
            .fillColor(
                order.orderStatus === 'Cancelled' ? '#dc2626' : '#73685e'
            )
            .text(`Order Status: ${order.orderStatus}`, rightX, doc.y + 4, {
                width: rightWidth,
                align: 'right'
            })

        const rightEndY = doc.y

        // Continue below both columns
        doc.y = Math.max(leftEndY, rightEndY) + 30
        doc.x = 50

        doc.fillColor('#000000')


        // Ordered Products - Invoice Table
        doc.moveDown()

        doc.font('Helvetica-Bold')
            .fontSize(12)
            .fillColor('#000000')
            .text('ORDER ITEMS')

        doc.moveDown(0.8)

        const tableX = 50
        const tableWidth = 495
        const headerHeight = 34
        const rowHeight = 55

        const columns = [
            { title: 'BOOK', x: tableX, width: 195, align: 'left' },
            { title: 'QTY', x: tableX + 195, width: 70, align: 'center' },
            { title: 'PRICE', x: tableX + 265, width: 105, align: 'right' },
            { title: 'TOTAL', x: tableX + 370, width: 125, align: 'right' }
        ]

        // Draw table header
        const drawTableHeader = () => {
            const headerY = doc.y

            doc.rect(tableX, headerY, tableWidth, headerHeight)
                .fill('#faf9f7')

            doc.moveTo(tableX, headerY)
                .lineTo(tableX + tableWidth, headerY)
                .strokeColor('#d6d3d1')
                .stroke()

            doc.moveTo(tableX, headerY + headerHeight)
                .lineTo(tableX + tableWidth, headerY + headerHeight)
                .stroke()

            columns.forEach(column => {
                doc.font('Helvetica')
                    .fontSize(10)
                    .fillColor('#57534e')
                    .text(
                        column.title,
                        column.x + 10,
                        headerY + 11,
                        {
                            width: column.width - 20,
                            align: column.align
                        }
                    )
            })

            doc.y = headerY + headerHeight
        }

        drawTableHeader()

        // Draw product rows
        order.orderItems.forEach((item, index) => {

            const cancelledItem =
                order.orderStatus === 'Cancelled' ||
                order.cancelledItems.some(
                    cancelledItem =>
                        cancelledItem.orderItemId.toString() === item._id.toString()
                )
                const originalPrice = item.originalPrice ?? item.price

            const rowY = doc.y

            // Add another page if the row does not fit
            if (rowY + rowHeight > doc.page.height - 50) {
                doc.addPage()
                drawTableHeader()
            }

            const currentRowY = doc.y

            // Book name
            doc.font('Helvetica')
                .fontSize(11)
                .fillColor('#1c1917')
                .text(
                    item.productName,
                    columns[0].x + 10,
                    currentRowY + 13,
                    {
                        width: columns[0].width - 20
                    }
                )

            // Author
            if (item.author) {
                doc.font('Helvetica')
                    .fontSize(9)
                    .fillColor('#78716c')
                    .text(
                        item.author,
                        columns[0].x + 10,
                        currentRowY + 30,
                        {
                            width: columns[0].width - 20
                        }
                    )
            }

            // Cancellation status
            if (cancelledItem) {
                doc.font('Helvetica-Bold')
                    .fontSize(8)
                    .fillColor('#dc2626')
                    .text(
                        'CANCELLED',
                        columns[0].x + 10,
                        currentRowY + (item.author ? 42 : 30),
                        {
                            width: columns[0].width - 20
                        }
                    )
            } else if (item.returnStatus === 'Return Approved') {
                doc.font('Helvetica-Bold')
                    .fontSize(8)
                    .fillColor('#059669')
                    .text(
                        'RETURN APPROVED',
                        columns[0].x + 10,
                        currentRowY + (item.author ? 42 : 30),
                        {
                            width: columns[0].width - 20
                        }
                    )
            }

            // Quantity
            doc.font('Helvetica')
                .fontSize(11)
                .fillColor('#1c1917')
                .text(
                    String(item.quantity),
                    columns[1].x + 5,
                    currentRowY + 20,
                    {
                        width: columns[1].width - 10,
                        align: 'center'
                    }
                )
 
            // Unit price
            if (originalPrice > item.price) {
                const priceX = columns[2].x + 5
                const priceWidth = columns[2].width - 15
                const originalPriceText = formatAmount(originalPrice)

                // Original price
                doc.font('Helvetica')
                    .fontSize(8)
                    .fillColor('#a8a29e')
                    .text(originalPriceText, priceX, currentRowY + 7, {
                        width: priceWidth,
                        align: 'right'
                    })

                // Strike-through line
                const originalTextWidth = doc.widthOfString(originalPriceText)
                const originalTextX = priceX + priceWidth - originalTextWidth

                doc.moveTo(originalTextX, currentRowY + 12)
                    .lineTo(originalTextX + originalTextWidth, currentRowY + 12)
                    .strokeColor('#a8a29e')
                    .stroke()

                // Discounted price
                doc.font('Helvetica-Bold')
                    .fontSize(9)
                    .fillColor('#1c1917')
                    .text(formatAmount(item.price), priceX, currentRowY + 19, {
                        width: priceWidth,
                        align: 'right'
                    })

                // Discount percentage
                doc.font('Helvetica-Bold')
                    .fontSize(7)
                    .fillColor('#059669')
                    .text(`${item.discountPercentage}% OFF`, priceX, currentRowY + 34, {
                        width: priceWidth,
                        align: 'right'
                    })
            } else {
                // Regular price when no discount is applied
                doc.font('Helvetica')
                    .fontSize(11)
                    .fillColor('#1c1917')
                    .text(formatAmount(item.price), columns[2].x + 5, currentRowY + 20, {
                        width: columns[2].width - 15,
                        align: 'right'
                    })
            }

            // Total price
            doc.text(
                formatAmount(item.totalPrice),
                columns[3].x + 5,
                currentRowY + 20,
                {
                    width: columns[3].width - 15,
                    align: 'right'
                }
            )

            // Bottom border
            doc.moveTo(tableX, currentRowY + rowHeight)
                .lineTo(tableX + tableWidth, currentRowY + rowHeight)
                .strokeColor('#e7e5e4')
                .stroke()

            doc.y = currentRowY + rowHeight
        })

        doc.moveDown(1)


        // Amount summary
        doc.moveDown()

        doc.font('Helvetica-Bold')
            .fontSize(12)
            .text('AMOUNT SUMMARY')

        doc.moveDown(0.5)

        const subtotal = order.orderStatus === 'Cancelled'
            ? 0
            : order.subtotal

        const grandTotal = order.orderStatus === 'Cancelled'
            ? 0
            : order.finalAmount

        const discount = order.orderStatus === 'Cancelled'
            ? 0
            : order.discount

        doc.font('Helvetica')
            .fontSize(10)
            .text(`Subtotal: ${formatAmount(subtotal)}`)
            .text(`Shipping: ${order.shippingCharge === 0 ? 'Free' : formatAmount(order.shippingCharge)}`)
            .text(`Discount: - ${formatAmount(discount)}`)

        doc.moveDown(0.5)

        doc.font('Helvetica-Bold')
            .fontSize(13)
            .text(`Grand Total: ${formatAmount(grandTotal)}`)

        doc.moveDown(3)

        // Footer
        doc.font('Helvetica')
            .fontSize(9)
            .fillColor('#78716c')
            .text(
                'Thank you for shopping with The Untold Stories!',
                50,
                doc.y + 30,
                {
                    width: 495,
                    align: 'center'
                }
            )

        // Finish PDF generation
        doc.end()

    } catch (error) {
        console.error('Invoice download error:', error)
        res.status(500).render('500')
    }
}


module.exports = {
    placeOrder,
    loadOrderSuccess,
    loadOrderFailure,
    loadMyOrders,
    loadOrderDetails,
    cancelOrder,
    cancelItem,
    requestOrderReturn,
    requestReturn,
    downloadInvoice
}

