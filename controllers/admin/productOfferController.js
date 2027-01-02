const ProductOffer = require('../../models/ProductOffer')
const Product = require('../../models/Product')



const parseDateInput = (dateString, isEndDate = false) => {
    if (!dateString || !/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
        return null;
    }

    const [year, month, day] = dateString.split('-').map(Number);

    const date = new Date(year, month - 1, day);

    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return null;
    }

    if (isEndDate) {
        date.setHours(23, 59, 59, 999);
    }

    return date;
};

const getTodayDateString = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};



const loadProductOffers = async (req, res) => {
    try {
        const products = await Product.find({
            isDeleted: false,
            isListed: true
        }).select('productName');

        const search = req.query.search || '';
        const currentPage = Math.max(1, parseInt(req.query.page) || 1);
        const limit = 3;

        let offerQuery = {
            isDeleted: false
        };

        if (search.trim()) {
            const searchRegex = new RegExp(
                search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
                'i'
            );

            const matchingProducts = await Product.find({
                productName: searchRegex
            }).select('_id');

            const productIds = matchingProducts.map(product => product._id);

            offerQuery.$or = [
                { name: searchRegex },
                { product: { $in: productIds } }
            ];
        }

        const totalOffers = await ProductOffer.countDocuments(offerQuery);

        const totalPages = Math.ceil(totalOffers / limit);
        const page = Math.min(currentPage, Math.max(totalPages, 1));
        const skip = (page - 1) * limit;

        const productOffers = await ProductOffer.find(offerQuery)
            .populate('product', 'productName')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit);

        const startIndex = totalOffers === 0 ? 0 : skip + 1;
        const endIndex = Math.min(skip + productOffers.length, totalOffers);

        const allProductOffers = await ProductOffer.find({
            isDeleted: false
        }).select('isActive startDate endDate');

        const currentDate = new Date();
        const totalProductOffers = allProductOffers.length;
        const activeProductOffers = allProductOffers.filter(offer =>
            offer.isActive &&
            offer.startDate <= currentDate &&
            offer.endDate >= currentDate
        ).length;

        const scheduledInactiveOffers = totalProductOffers - activeProductOffers;

        return res.render('product-offer', {
            title: 'Product Offers',
            products,
            productOffers,
            search,
            currentPage: page,
            totalPages,
            resultCount: totalOffers,
            startIndex,
            endIndex,
            totalProductOffers,
            activeProductOffers,
            scheduledInactiveOffers
        });

    } catch (error) {
        console.error('Error loading product offers:', error);
        res.redirect('/admin/products');
    }
};



const createProductOffer = async (req, res) => {
    try {
        const {
            name,
            product,
            discountPercentage,
            startDate,
            endDate
        } = req.body || {};

        const offerName = typeof name === 'string' ? name.trim() : '';

        if (!offerName) {
            return res.status(400).json({
                success: false,
                message: 'Offer name is required.'
            });
        }

        const existingOffer = await ProductOffer.findOne({
            name: offerName,
            isDeleted: false
        }).collation({
            locale: 'en',
            strength: 2
        });

        if (existingOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        if (!product || !require('mongoose').Types.ObjectId.isValid(product)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid product.'
            });
        }

        const existingProduct = await Product.findOne({
            _id: product,
            isListed: true,
            isDeleted: false
        });

        if (!existingProduct) {
            return res.status(400).json({
                success: false,
                message: 'Selected product is unavailable.'
            });
        }

        const discount = Number(discountPercentage);

        if (
            discountPercentage === undefined ||
            discountPercentage === null ||
            discountPercentage === '' ||
            !Number.isFinite(discount) ||
            discount < 1 ||
            discount > 100
        ) {
            return res.status(400).json({
                success: false,
                message: 'Discount must be between 1% and 100%.'
            });
        }

        if (!startDate || !endDate) {
            return res.status(400).json({
                success: false,
                message: 'Both start date and end date are required.'
            });
        }

        if (startDate < getTodayDateString()) {
            return res.status(400).json({
                success: false,
                message: 'Start date cannot be in the past.'
            });
        }

        const offerStartDate = parseDateInput(startDate);
        const offerEndDate = parseDateInput(endDate, true);

        if (!offerStartDate || !offerEndDate) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid dates.'
            });
        }

        if (endDate <= startDate) {
            return res.status(400).json({
                success: false,
                message: 'End date must be later than start date.'
            });
        }

        const overlappingOffer = await ProductOffer.findOne({
            product,
            isDeleted: false,
            startDate: { $lte: offerEndDate },
            endDate: { $gte: offerStartDate }
        });

        if (overlappingOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer already exists for this product during the selected dates.'
            });
        }

        const newOffer = new ProductOffer({
            name: offerName,
            product,
            discountPercentage: discount,
            startDate: offerStartDate,
            endDate: offerEndDate
        });

        await newOffer.save();

        return res.status(201).json({
            success: true,
            message: 'Product offer created successfully.'
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: 'Please check the offer details and try again.'
            });
        }

        console.error('Error creating product offer:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while creating the offer.'
        });
    }
};



const updateProductOffer = async (req, res) => {
    try {
        const { id } = req.params;

        const {
            name,
            discountPercentage,
            startDate,
            endDate
        } = req.body || {};

        const existingOffer = await ProductOffer.findOne({
            _id: id,
            isDeleted: false
        });

        if (!existingOffer) {
            return res.status(404).json({
                success: false,
                message: 'Product offer not found.'
            });
        }

        const offerName = typeof name === 'string' ? name.trim() : '';

        if (!offerName) {
            return res.status(400).json({
                success: false,
                message: 'Offer name is required.'
            });
        }

        const duplicateOffer = await ProductOffer.findOne({
            _id: { $ne: id },
            name: offerName,
            isDeleted: false
        }).collation({
            locale: 'en',
            strength: 2
        });

        if (duplicateOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        const discount = Number(discountPercentage);

        if (
            discountPercentage === undefined ||
            discountPercentage === null ||
            discountPercentage === '' ||
            !Number.isFinite(discount) ||
            discount < 1 ||
            discount > 100
        ) {
            return res.status(400).json({
                success: false,
                message: 'Discount must be between 1% and 100%.'
            });
        }

        if (!startDate || !endDate) {
            return res.status(400).json({
                success: false,
                message: 'Both start date and end date are required.'
            });
        }

        if (startDate < getTodayDateString()) {
            return res.status(400).json({
                success: false,
                message: 'Start date cannot be in the past.'
            });
        }

        const offerStartDate = parseDateInput(startDate);
        const offerEndDate = parseDateInput(endDate, true);

        if (!offerStartDate || !offerEndDate) {
            return res.status(400).json({
                success: false,
                message: 'Please provide valid dates.'
            });
        }

        if (endDate <= startDate) {
            return res.status(400).json({
                success: false,
                message: 'End date must be later than start date.'
            });
        }

        const overlappingOffer = await ProductOffer.findOne({
            _id: { $ne: id },
            product: existingOffer.product,
            isDeleted: false,
            startDate: { $lte: offerEndDate },
            endDate: { $gte: offerStartDate }
        });

        if (overlappingOffer) {
            return res.status(400).json({
                success: false,
                message: 'An offer already exists for this product during the selected dates.'
            });
        }

        existingOffer.name = offerName;
        existingOffer.discountPercentage = discount;
        existingOffer.startDate = offerStartDate;
        existingOffer.endDate = offerEndDate;

        await existingOffer.save();

        return res.status(200).json({
            success: true,
            message: 'Product offer updated successfully.'
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(400).json({
                success: false,
                message: 'An offer with this name already exists.'
            });
        }

        if (error.name === 'ValidationError') {
            return res.status(400).json({
                success: false,
                message: 'Please check the offer details and try again.'
            });
        }

        console.error('Error updating product offer:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the offer.'
        });
    }
};



const deleteProductOffer = async (req, res) => {
    try {
        const { id } = req.params;

        const productOffer = await ProductOffer.findOne({
            _id: id,
            isDeleted: false
        });

        if (!productOffer) {
            return res.status(404).json({
                success: false,
                message: 'Product offer not found.'
            });
        }

        productOffer.isDeleted = true;

        await productOffer.save();

        return res.status(200).json({
            success: true,
            message: 'Product offer deleted successfully.'
        });

    } catch (error) {
        console.error('Error deleting product offer:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while deleting the offer.'
        });
    }
};

module.exports = {
    loadProductOffers,
    createProductOffer,
    updateProductOffer,
    deleteProductOffer
}