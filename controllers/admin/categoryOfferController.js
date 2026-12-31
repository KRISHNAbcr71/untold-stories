const mongoose = require('mongoose')
const CategoryOffer = require('../../models/CategoryOffer');
const Category = require('../../models/Category');



const loadCategoryOffers = async (req, res) => {
    try {
        const categories = await Category.find({
            isListed: true,
            isDeleted: false
        }).sort({ name: 1 });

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

            const matchingCategories = await Category.find({
                name: searchRegex
            }).select('_id');

            const categoryIds = matchingCategories.map(category => category._id);

            offerQuery.$or = [
                { name: searchRegex },
                { category: { $in: categoryIds } }
            ];
        }

        const totalOffers = await CategoryOffer.countDocuments(offerQuery);

        const totalPages = Math.ceil(totalOffers / limit);
        const page = Math.min(currentPage, Math.max(totalPages, 1));
        const skip = (page - 1) * limit;

        const offers = await CategoryOffer.find(offerQuery)
            .populate('category', 'name')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit);

        const startIndex = totalOffers === 0 ? 0 : skip + 1;
        const endIndex = Math.min(skip + offers.length, totalOffers);

        const allOffers = await CategoryOffer.find({
            isDeleted: false
        }).select('isActive startDate endDate');

        const currentDate = new Date();

        const activeOffers = allOffers.filter(offer =>
            offer.isActive &&
            offer.startDate <= currentDate &&
            offer.endDate >= currentDate
        ).length;

        const scheduledInactiveOffers = allOffers.length - activeOffers;

        return res.render('category-offer', {
            categories,
            offers,
            totalOffers: allOffers.length,
            activeOffers,
            scheduledInactiveOffers,
            search,
            currentPage: page,
            totalPages,
            resultCount: totalOffers,
            startIndex,
            endIndex
        });

    } catch (error) {
        console.error('Category offers page loading error:', error);
        return res.status(500).render('500');
    }
};






const parseDateInput = (dateString, isEndDate = false) => {

    if (
        typeof dateString !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(dateString)
    ) {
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
}


const getTodayDateString = () => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}


const createCategoryOffer = async (req, res) => {
    try {

        const {
            name,
            category,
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

        const existingOffer = await CategoryOffer.findOne({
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

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const existingActiveOffer = await CategoryOffer.findOne({
            category,
            isActive: true,
            isDeleted: false,
            startDate: { $lte: today },
            endDate: { $gte: today }
        });

        if (existingActiveOffer) {
            return res.status(400).json({
                success: false,
                message: 'An active offer already exists for this category.'
            });
        }

        if (!category || !mongoose.Types.ObjectId.isValid(category)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid category.'
            });
        }

        const existingCategory = await Category.findOne({
            _id: category,
            isListed: true,
            isDeleted: false
        });

        if (!existingCategory) {
            return res.status(400).json({
                success: false,
                message: 'Selected category is unavailable.'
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

        const newOffer = new CategoryOffer({
            name: offerName,
            category,
            discountPercentage: discount,
            startDate: offerStartDate,
            endDate: offerEndDate
        });

        await newOffer.save();


        return res.status(201).json({
            success: true,
            message: 'Category offer created successfully.'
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

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while creating the offer.'
        });
    }
}




const updateCategoryOffer = async (req, res) => {
    try {

        const { id } = req.params;
        const {
            name,
            category,
            discountPercentage,
            startDate,
            endDate
        } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid offer ID.'
            });
        }

        const offerName = typeof name === 'string' ? name.trim() : '';

        if (!offerName) {
            return res.status(400).json({
                success: false,
                message: 'Offer name is required.'
            });
        }

        const existingOffer = await CategoryOffer.findOne({
            name: offerName,
            isDeleted: false,
            _id: { $ne: id }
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

        const offer = await CategoryOffer.findOne({
            _id: id,
            isDeleted: false
        });

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Category offer not found.'
            });
        }

        if (!category || !mongoose.Types.ObjectId.isValid(category)) {
            return res.status(400).json({
                success: false,
                message: 'Please select a valid category.'
            });
        }

        const existingCategory = await Category.findOne({
            _id: category,
            isListed: true,
            isDeleted: false
        });

        if (!existingCategory) {
            return res.status(400).json({
                success: false,
                message: 'Selected category is unavailable.'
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

        offer.name = offerName;
        offer.category = category;
        offer.discountPercentage = discount;
        offer.startDate = offerStartDate;
        offer.endDate = offerEndDate;

        await offer.save();

        return res.status(200).json({
            success: true,
            message: 'Category offer updated successfully.'
        });

    } catch (error) {
        console.error('Category offer update error:', error);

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

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while updating the offer.'
        });
    }
};



const deleteCategoryOffer = async (req, res) => {
    try {
        const { id } = req.params;

        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid category offer ID.'
            });
        }

        const offer = await CategoryOffer.findOne({
            _id: id,
            isDeleted: false
        });

        if (!offer) {
            return res.status(404).json({
                success: false,
                message: 'Category offer not found.'
            });
        }

        offer.isDeleted = true;
        await offer.save();

        return res.status(200).json({
            success: true,
            message: 'Category offer deleted successfully.'
        });

    } catch (error) {
        console.error('Delete Category Offer Error:', error);

        return res.status(500).json({
            success: false,
            message: 'Something went wrong while deleting the category offer.'
        });
    }
};


module.exports = {
    loadCategoryOffers,
    createCategoryOffer,
    updateCategoryOffer,
    deleteCategoryOffer
};

