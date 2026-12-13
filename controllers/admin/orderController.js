const mongoose = require('mongoose')
const Order = require('../../models/Order')
const Product = require('../../models/Product')





const loadOrders = async (req, res) => {
    try {
        const search = typeof req.query.search === 'string'
            ? req.query.search.trim()
            : '';
        const allowedSortOrders = ['newest', 'oldest'];
        const allowedDateRanges = ['all', 'yesterday', 'last7', 'last30'];
        const allowedOrderStatuses = [
            'all',
            'Confirmed',
            'Packed',
            'Shipped',
            'Delivered',
            'Cancelled',
            'Returned'
        ];
        const allowedPaymentStatuses = [
            'all',
            'Pending',
            'Paid',
            'Failed',
            'Refunded'
        ];

        const sortOrder = allowedSortOrders.includes(req.query.sortOrder)
            ? req.query.sortOrder
            : 'newest';

        const dateRange = allowedDateRanges.includes(req.query.dateRange)
            ? req.query.dateRange
            : 'all';

        const orderStatus = allowedOrderStatuses.includes(req.query.orderStatus)
            ? req.query.orderStatus
            : 'all';

        const paymentStatus = allowedPaymentStatuses.includes(req.query.paymentStatus)
            ? req.query.paymentStatus
            : 'all';

        const limit = 5;
        let page = parseInt(req.query.page, 10) || 1;

        if (page < 1) {
            page = 1;
        }

        const matchConditions = {};

        if (search) {
            const escapedSearch = search.replace(
                /[.*+?^${}()|[\]\\]/g,
                '\\$&'
            );

            const searchRegex = {
                $regex: escapedSearch,
                $options: 'i'
            };

            matchConditions.$or = [
                { orderId: searchRegex },
                { 'user.name': searchRegex },
                { 'user.email': searchRegex }
            ];
        }

        if (orderStatus !== 'all') {
            matchConditions.orderStatus = orderStatus;
        }

        if (paymentStatus !== 'all') {
            matchConditions.paymentStatus = paymentStatus;
        }

        const now = new Date();
        let startDate = null;
        let endDate = null;

        if (dateRange === 'yesterday') {
            endDate = new Date(now);
            endDate.setHours(0, 0, 0, 0);

            startDate = new Date(endDate);
            startDate.setDate(startDate.getDate() - 1);
        } else if (dateRange === 'last7') {
            startDate = new Date(now);
            startDate.setHours(0, 0, 0, 0);
            startDate.setDate(startDate.getDate() - 6);
        } else if (dateRange === 'last30') {
            startDate = new Date(now);
            startDate.setHours(0, 0, 0, 0);
            startDate.setDate(startDate.getDate() - 29);
        }

        if (startDate || endDate) {
            matchConditions.createdAt = {};

            if (startDate) {
                matchConditions.createdAt.$gte = startDate;
            }

            if (endDate) {
                matchConditions.createdAt.$lt = endDate;
            }
        }

        const filterPipeline = [
            {
                $lookup: {
                    from: 'users',
                    localField: 'user',
                    foreignField: '_id',
                    as: 'user'
                }
            },
            {
                $unwind: '$user'
            },
            {
                $match: matchConditions
            }
        ];

        const countResult = await Order.aggregate([
            ...filterPipeline,
            {
                $count: 'total'
            }
        ]);

        const totalOrders = countResult.length > 0
            ? countResult[0].total
            : 0;

        const totalPages = Math.ceil(totalOrders / limit);

        if (totalPages > 0 && page > totalPages) {
            page = totalPages;
        }

        if (totalPages === 0) {
            page = 1;
        }

        const sortDirection = sortOrder === 'oldest' ? 1 : -1;

        const orders = await Order.aggregate([
            ...filterPipeline,
            {
                $sort: {
                    createdAt: sortDirection
                }
            },
            {
                $skip: (page - 1) * limit
            },
            {
                $limit: limit
            }
        ]);

        const orderStatusCounts = await Order.aggregate([
            {
                $group: {
                    _id: '$orderStatus',
                    count: { $sum: 1 }
                }
            }
        ]);

        const returnStatusCounts = await Order.aggregate([
            {
                $unwind: '$orderItems'
            },
            {
                $group: {
                    _id: '$orderItems.returnStatus',
                    count: { $sum: 1 }
                }
            }
        ]);

        const statusCounts = {
            all: 0,
            confirmed: 0,
            packed: 0,
            shipped: 0,
            delivered: 0,
            cancelled: 0,
            returnRequested: 0,
            returnApproved: 0,
            returnRejected: 0,
            returned: 0
        };

        orderStatusCounts.forEach((item) => {
            if (!item._id) return;

            if (item._id === 'Confirmed') {
                statusCounts.confirmed = item.count;
            } else if (item._id === 'Packed') {
                statusCounts.packed = item.count;
            } else if (item._id === 'Shipped') {
                statusCounts.shipped = item.count;
            } else if (item._id === 'Delivered') {
                statusCounts.delivered = item.count;
            } else if (item._id === 'Cancelled') {
                statusCounts.cancelled = item.count;
            }

            statusCounts.all += item.count;
        });

        returnStatusCounts.forEach((item) => {
            if (!item._id) return;

            if (item._id === 'Return Requested') {
                statusCounts.returnRequested = item.count;
            } else if (item._id === 'Return Approved') {
                statusCounts.returnApproved = item.count;
                statusCounts.returned = item.count;
            } else if (item._id === 'Return Rejected') {
                statusCounts.returnRejected = item.count;
            }
        });

        res.render('admin-orders', {
            orders,
            page,
            limit,
            totalOrders,
            totalPages,
            search,
            sortOrder,
            dateRange,
            orderStatus,
            paymentStatus,
            statusCounts
        });

    } catch (error) {
        console.error('Error loading orders:', error.stack || error);
        res.status(500).render('500');
    }
};







const updateOrderStatus = async (req, res) => {
    try {
        const { orderId } = req.params
        const { status } = req.body

        const allowedStatuses = [
            'Confirmed',
            'Packed',
            'Shipped',
            'Delivered',
            'Cancelled'
        ]

        if (!allowedStatuses.includes(status)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid order status'
            })
        }

        const order = await Order.findById(orderId)

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            })
        }

        if (['Delivered', 'Cancelled'].includes(order.orderStatus)) {
            return res.status(400).json({
                success: false,
                message: `This order cannot be changed because its status is ${order.orderStatus}.`
            })
        }

        const allItemsCancelled = order.orderItems.length > 0 &&
            order.orderItems.every(orderItem =>
                order.cancelledItems.some(cancelledItem =>
                    cancelledItem.orderItemId.equals(orderItem._id)
                )
            )

        if (allItemsCancelled) {
            return res.status(400).json({
                success: false,
                message: 'This order cannot be changed because all its items have been cancelled.'
            })
        }

        order.orderStatus = status

        if (status === 'Delivered' && order.paymentMethod === 'COD') {
            order.paymentStatus = 'Paid'
        }

        await order.save()

        res.json({
            success: true,
            message: 'Order status updated successfully'
        })

    } catch (error) {
        console.error('Error updating order status:', error)

        res.status(500).json({
            success: false,
            message: 'Failed to update order status'
        })
    }
}




const getReturnRequests = async (req, res) => {
    try {
        const { orderId } = req.params

        const order = await Order.findById(orderId)

        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found'
            })
        }

        const returnItems = order.orderItems.filter(item =>
            item.returnStatus === 'Return Requested'
        )

        if (returnItems.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'No pending return requests found'
            })
        }

        res.json({
            success: true,
            orderId: order.orderId,
            returnItems
        })

    } catch (error) {
        console.error('Error fetching return requests:', error)

        res.status(500).json({
            success: false,
            message: 'Failed to fetch return requests'
        })
    }
}





const reviewItemReturn = async (req, res) => {
    let session

    try {
        const { orderId, orderItemId } = req.params
        const { action } = req.body

        if (!['approve', 'reject'].includes(action)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid return action'
            })
        }

        session = await mongoose.startSession()

        await session.withTransaction(async () => {

            const order = await Order.findById(orderId).session(session)

            if (!order) {
                const error = new Error('Order not found')
                error.statusCode = 404
                throw error
            }

            const orderItem = order.orderItems.id(orderItemId)

            if (!orderItem) {
                const error = new Error('Order item not found')
                error.statusCode = 404
                throw error
            }

            if (
                orderItem.returnStatus !== 'Return Requested' ||
                orderItem.returnRequestType !== 'Item'
            ) {
                const error = new Error('This return request has already been reviewed or is invalid')
                error.statusCode = 400
                throw error
            }

            if (action === 'approve') {
                const stockUpdate = await Product.updateOne(
                    {
                        _id: orderItem.product
                    },
                    {
                        $inc: {
                            quantity: orderItem.quantity
                        }
                    },
                    { session }
                )

                if (stockUpdate.matchedCount === 0) {
                    const error = new Error('Product not found')
                    error.statusCode = 404
                    throw error
                }

                orderItem.returnStatus = 'Return Approved'
            } else {
                orderItem.returnStatus = 'Return Rejected'
            }

            orderItem.returnReviewedAt = new Date()

            if (action === 'approve') {

                const cancelledItemIds = (order.cancelledItems || []).map(item =>
                    item.orderItemId.toString()
                )

                const remainingItems = order.orderItems.filter(item =>
                    !cancelledItemIds.includes(item._id.toString())
                )

                const allItemsReturned = remainingItems.length > 0 &&
                    remainingItems.every(item =>
                        item.returnStatus === 'Return Approved'
                    )

                if (allItemsReturned) {
                    order.orderStatus = 'Returned'
                }
            }

            await order.save({ session })
        })

        return res.json({
            success: true,
            message: action === 'approve'
                ? 'Return approved and stock restored successfully'
                : 'Return request rejected successfully'
        })

    } catch (error) {
        console.error('Error reviewing item return:', error)

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Failed to review return request'
        })

    } finally {
        if (session) {
            await session.endSession()
        }
    }
}






const reviewOrderReturn = async (req, res) => {
    let session

    try {
        const { orderId } = req.params
        const { action } = req.body

        if (!['approve', 'reject'].includes(action)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid return action'
            })
        }

        session = await mongoose.startSession()

        await session.withTransaction(async () => {

            const order = await Order.findById(orderId).session(session)

            if (!order) {
                const error = new Error('Order not found')
                error.statusCode = 404
                throw error
            }

            const returnItems = order.orderItems.filter(item =>
                item.returnStatus === 'Return Requested' &&
                item.returnRequestType === 'Order'
            )

            if (returnItems.length === 0) {
                const error = new Error('No pending order return requests found')
                error.statusCode = 400
                throw error
            }

            if (action === 'approve') {
                for (const item of returnItems) {

                    const stockUpdate = await Product.updateOne(
                        {
                            _id: item.product
                        },
                        {
                            $inc: {
                                quantity: item.quantity
                            }
                        },
                        { session }
                    )

                    if (stockUpdate.matchedCount === 0) {
                        const error = new Error(
                            `Product not found: ${item.productName}`
                        )
                        error.statusCode = 404
                        throw error
                    }

                    item.returnStatus = 'Return Approved'
                    item.returnReviewedAt = new Date()
                }
            } else {
                for (const item of returnItems) {
                    item.returnStatus = 'Return Rejected'
                    item.returnReviewedAt = new Date()
                }
            }

            const cancelledItemIds = (order.cancelledItems || []).map(item =>
                item.orderItemId.toString()
            )

            const remainingItems = order.orderItems.filter(item =>
                !cancelledItemIds.includes(item._id.toString())
            )

            const allItemsReturned = remainingItems.length > 0 &&
                remainingItems.every(item =>
                    item.returnStatus === 'Return Approved'
                )

            if (allItemsReturned) {
                order.orderStatus = 'Returned'
            }

            await order.save({ session })
        })

        return res.json({
            success: true,
            message: action === 'approve'
                ? 'Return approved and stock restored successfully'
                : 'Return request rejected successfully'
        })

    } catch (error) {
        console.error('Error reviewing order return:', error)

        return res.status(error.statusCode || 500).json({
            success: false,
            message: error.message || 'Failed to review return request'
        })

    } finally {
        if (session) {
            await session.endSession()
        }
    }
}





module.exports = {
    loadOrders,
    updateOrderStatus,
    getReturnRequests,
    reviewItemReturn,
    reviewOrderReturn
}